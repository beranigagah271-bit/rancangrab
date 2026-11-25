import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import type { ResourceCategory } from '../src/types/rab.ts';

export interface ParsedImportItem {
  code: string;
  description: string;
  unit: string;
  volume: number;
  unitPrice: number;
  totalPrice: number;
  category: ResourceCategory;
  notes?: string;
}

export interface ParsedImportDivision {
  code: string;
  name: string;
  terminLabel?: string;
  projectPicName?: string;
  fieldPicName?: string;
  items: ParsedImportItem[];
}

export interface ParsedProjectMetadata {
  name?: string;
  code?: string;
  client?: string;
  location?: string;
  projectPicName?: string;
  fieldPicName?: string;
  officePhone?: string;
  mobilePhone?: string;
  officeAddress?: string;
  taxPercent?: number;
}

export interface ParsedImportResult {
  fileName: string;
  fileType: 'excel' | 'word';
  sheetNames: string[];
  selectedSheet: string;
  metadata: ParsedProjectMetadata;
  divisions: ParsedImportDivision[];
  warnings: string[];
  rawRowsCount: number;
}

export function parseFlexibleNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (raw === null || raw === undefined) return 0;
  let s = String(raw).trim();
  if (!s) return 0;
  s = s.replace(/rp\.?/gi, '').replace(/idr/gi, '').replace(/\s+/g, '');
  if (!s) return 0;

  // Indonesian format: 1.250.000 or 1.250.000,50
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
    s = s.replace(/\./g, '').replace(',', '.');
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  // English/US format: 1,250,000 or 1,250,000.50
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
    s = s.replace(/,/g, '');
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }

  // Single comma decimal: 125,5
  if (/^-?\d+,\d{1,4}$/.test(s)) {
    const n = Number(s.replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }

  // Fallback strip non-numeric except dot & minus
  const cleaned = s.replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function inferCategory(text: string): ResourceCategory {
  const lower = text.toLowerCase();
  if (
    /(upah|tenaga|pekerja|tukang|mandor|operator|driver|mekanik|kepala tukang|helper|manpower)/.test(
      lower,
    )
  ) {
    return 'upah';
  }
  if (
    /(alat|excavator|dozer|buldozer|dump truck|crane|compactor|stamper|genset|concrete mixer|molen|scaffolding|sewa alat|heavy equipment)/.test(
      lower,
    )
  ) {
    return 'alat';
  }
  if (
    /(material|semen|pasir|batu|split|besi|baja|beton|ready mix|batako|bata|keramik|cat|pipa|kabel|kayu|tripleks|multipleks|aspal|hotmix|pupuk|bibit|pakan|panel)/.test(
      lower,
    )
  ) {
    return 'material';
  }
  return 'jasa';
}

function looksLikeDivisionCode(code: string): boolean {
  const c = code.trim();
  if (!c) return false;
  return /^(div|bab|bag|paket|epc|it|om|[ivxlcdm]{1,5}|[a-z])$/i.test(c) || /^div[-.\s]?\w+$/i.test(c);
}

function looksLikeTotalRow(text: string): boolean {
  const lower = text.trim().toLowerCase();
  return /^(jumlah|subtotal|sub total|total|grand total|ppn|pajak|terbilang|rekapitulasi|dibulatkan)/.test(
    lower,
  );
}

interface ColumnMap {
  codeIdx: number;
  descIdx: number;
  unitIdx: number;
  volIdx: number;
  priceIdx: number;
  totalIdx: number;
  divisionIdx: number;
  categoryIdx: number;
}

function detectHeaderRow(rows: string[][]): { headerRowIdx: number; cols: ColumnMap } | null {
  const limit = Math.min(rows.length, 40);
  for (let r = 0; r < limit; r++) {
    const row = rows[r].map((c) => c.trim().toLowerCase());
    if (row.filter(Boolean).length < 2) continue;

    let codeIdx = -1;
    let descIdx = -1;
    let unitIdx = -1;
    let volIdx = -1;
    let priceIdx = -1;
    let totalIdx = -1;
    let divisionIdx = -1;
    let categoryIdx = -1;

    row.forEach((cell, idx) => {
      if (!cell) return;
      if (divisionIdx === -1 && /(divisi|bab|bagian|kelompok|wbs)/.test(cell) && !/kode/.test(cell)) {
        divisionIdx = idx;
      } else if (
        codeIdx === -1 &&
        (/^(no\.?|kode|code|pos|item\.?\s*no)$/.test(cell) || /kode\s*(item|pekerjaan|ahsp|wbs)/.test(cell))
      ) {
        codeIdx = idx;
      } else if (
        descIdx === -1 &&
        /(uraian|pekerjaan|deskripsi|description|nama\s*item|jenis\s*pekerjaan|spesifikasi|item\s*pekerjaan|kegiatan)/.test(
          cell,
        )
      ) {
        descIdx = idx;
      } else if (unitIdx === -1 && /^(sat\.?|satuan|unit|uom)$/.test(cell)) {
        unitIdx = idx;
      } else if (volIdx === -1 && /(vol\.?|volume|qty|kuantitas|banyaknya)/.test(cell)) {
        volIdx = idx;
      } else if (
        priceIdx === -1 &&
        /(harga\s*satuan|hrg\.?\s*sat|unit\s*price|tarif|harga\s*\(rp\)|harga$)/.test(cell)
      ) {
        priceIdx = idx;
      } else if (
        totalIdx === -1 &&
        /(jumlah\s*harga|total\s*harga|jumlah\s*\(rp\)|subtotal|sub\s*total|amount|total$)/.test(cell)
      ) {
        totalIdx = idx;
      } else if (categoryIdx === -1 && /(kategori|jenis\s*biaya|sumber\s*daya)/.test(cell)) {
        categoryIdx = idx;
      }
    });

    // Must match at least description + one numeric/unit column (or unit + vol/price)
    const numericMatches = [unitIdx, volIdx, priceIdx, totalIdx].filter((x) => x !== -1).length;
    if (descIdx !== -1 && numericMatches >= 2) {
      return {
        headerRowIdx: r,
        cols: {
          codeIdx,
          descIdx,
          unitIdx,
          volIdx,
          priceIdx,
          totalIdx,
          divisionIdx,
          categoryIdx,
        },
      };
    }
  }
  return null;
}

function extractMetadataFromRows(rows: string[][], maxRow: number): ParsedProjectMetadata {
  const meta: ParsedProjectMetadata = {};
  const scanLimit = Math.min(rows.length, maxRow > 0 ? maxRow : 25);

  for (let r = 0; r < scanLimit; r++) {
    const cells = rows[r].map((c) => c.trim()).filter(Boolean);
    if (cells.length === 0) continue;

    // Pair key-value inside row cells (e.g. ["Nama Proyek", ":", "Pembangunan Gedung"])
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      // Support "Key : Value" in single cell
      const inlineMatch = cell.match(/^([^:]{3,45}):\s*(.+)$/);
      let label = '';
      let value = '';
      if (inlineMatch) {
        label = inlineMatch[1].trim().toLowerCase();
        value = inlineMatch[2].trim();
      } else if (i + 1 < cells.length) {
        label = cell.replace(/:$/, '').trim().toLowerCase();
        const candidate = cells[i + 1] === ':' && i + 2 < cells.length ? cells[i + 2] : cells[i + 1];
        if (candidate && candidate !== ':') {
          value = candidate.trim();
        }
      }

      if (!label || !value || value.length > 180) continue;

      if (!meta.name && /(nama proyek|pekerjaan|paket pekerjaan|project name|judul)/.test(label)) {
        meta.name = value;
      } else if (!meta.code && /(kode proyek|no\.?\s*kontrak|project code|nomor)/.test(label)) {
        meta.code = value;
      } else if (!meta.client && /(klien|pemberi tugas|pemilik|client|instansi)/.test(label)) {
        meta.client = value;
      } else if (!meta.location && /^(lokasi|lokasi proyek|tempat|wilayah)$/.test(label)) {
        meta.location = value;
      } else if (
        !meta.projectPicName &&
        /(penanggung jawab project|penanggung jawab proyek|pj project|project manager)/.test(label)
      ) {
        meta.projectPicName = value;
      } else if (
        !meta.fieldPicName &&
        /(penanggung jawab lapangan|pj lapangan|site manager|pelaksana lapangan)/.test(label)
      ) {
        meta.fieldPicName = value;
      } else if (
        !meta.officePhone &&
        /(telp\.?\s*kantor|telepon kantor|no\.?\s*telp|office phone)/.test(label)
      ) {
        meta.officePhone = value;
      } else if (!meta.mobilePhone && /(handphone|no\.?\s*hp|whatsapp|mobile)/.test(label)) {
        meta.mobilePhone = value;
      } else if (!meta.officeAddress && /(alamat kantor|alamat|office address)/.test(label)) {
        meta.officeAddress = value;
      } else if (meta.taxPercent === undefined && /(ppn|pajak)/.test(label)) {
        const pct = parseFlexibleNumber(value.replace('%', ''));
        if (pct >= 0 && pct <= 30) meta.taxPercent = pct;
      }
    }
  }
  return meta;
}

function parseRowsIntoDivisions(
  rows: string[][],
  warnings: string[],
  defaultDivisionName?: string,
): { divisions: ParsedImportDivision[]; metadata: ParsedProjectMetadata } {
  const detected = detectHeaderRow(rows);

  if (!detected) {
    // Fallback: extract any rows that contain a description + number
    const fallbackItems: ParsedImportItem[] = [];
    for (let r = 0; r < rows.length; r++) {
      const cells = rows[r].map((c) => c.trim()).filter(Boolean);
      if (cells.length < 2) continue;
      if (looksLikeTotalRow(cells[0])) continue;

      const textCells = cells.filter((c) => /[a-zA-Z]{3,}/.test(c));
      const numCells = cells
        .map((c) => parseFlexibleNumber(c))
        .filter((n) => Number.isFinite(n) && n > 0);
      if (textCells.length === 0 || numCells.length === 0) continue;

      const desc = textCells.sort((a, b) => b.length - a.length)[0];
      const unitCandidate = cells.find((c) => /^[a-zA-Z0-9/%]{1,8}$/.test(c) && !/^\d+$/.test(c)) || 'unit';
      const vol = numCells.length >= 2 ? numCells[0] : 1;
      const price = numCells.length >= 2 ? numCells[numCells.length - 1] : numCells[0];
      if (!desc || price <= 0) continue;

      fallbackItems.push({
        code: `1.${fallbackItems.length + 1}`,
        description: desc,
        unit: unitCandidate,
        volume: vol,
        unitPrice: Math.round(price),
        totalPrice: Math.round(vol * price),
        category: inferCategory(desc),
      });
    }

    if (fallbackItems.length === 0) {
      warnings.push(
        'Header tabel RAB standar (No/Kode, Uraian Pekerjaan, Satuan, Volume, Harga Satuan) tidak terdeteksi secara otomatis.',
      );
      return {
        divisions: [],
        metadata: extractMetadataFromRows(rows, rows.length),
      };
    }

    warnings.push(
      'Header tabel tidak persis standar; sistem menggunakan mode deteksi otomatis baris pekerjaan.',
    );
    return {
      divisions: [
        {
          code: 'DIV-I',
          name: defaultDivisionName || 'Pekerjaan Utama (Hasil Konversi)',
          items: fallbackItems,
        },
      ],
      metadata: extractMetadataFromRows(rows, rows.length),
    };
  }

  const { headerRowIdx, cols } = detected;
  const metadata = extractMetadataFromRows(rows, headerRowIdx);
  const divisions: ParsedImportDivision[] = [];
  let currentDiv: ParsedImportDivision | null = null;

  const ensureDiv = (code?: string, name?: string): ParsedImportDivision => {
    const cleanName = (name || '').trim();
    const cleanCode = (code || '').trim();
    const existing = divisions.find(
      (d) =>
        (cleanName && d.name.toLowerCase() === cleanName.toLowerCase()) ||
        (cleanCode && d.code.toLowerCase() === cleanCode.toLowerCase()),
    );
    if (existing) {
      currentDiv = existing;
      return existing;
    }
    const created: ParsedImportDivision = {
      code: cleanCode || `DIV-${divisions.length + 1}`,
      name: cleanName || defaultDivisionName || `Divisi Pekerjaan ${divisions.length + 1}`,
      items: [],
    };
    divisions.push(created);
    currentDiv = created;
    return created;
  };

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const rawRow = rows[r];
    if (!rawRow || rawRow.every((c) => !c.trim())) continue;

    const codeCell = cols.codeIdx !== -1 ? (rawRow[cols.codeIdx] || '').trim() : '';
    const descCell = cols.descIdx !== -1 ? (rawRow[cols.descIdx] || '').trim() : '';
    const unitCell = cols.unitIdx !== -1 ? (rawRow[cols.unitIdx] || '').trim() : '';
    const volVal = cols.volIdx !== -1 ? parseFlexibleNumber(rawRow[cols.volIdx]) : 0;
    const priceVal = cols.priceIdx !== -1 ? parseFlexibleNumber(rawRow[cols.priceIdx]) : 0;
    const totalVal = cols.totalIdx !== -1 ? parseFlexibleNumber(rawRow[cols.totalIdx]) : 0;
    const divCell = cols.divisionIdx !== -1 ? (rawRow[cols.divisionIdx] || '').trim() : '';
    const catCell = cols.categoryIdx !== -1 ? (rawRow[cols.categoryIdx] || '').trim().toLowerCase() : '';

    // Skip totals/subtotal rows
    if (looksLikeTotalRow(descCell) || looksLikeTotalRow(codeCell)) continue;
    // Skip repeated header rows
    if (
      /uraian/i.test(descCell) &&
      (/satuan/i.test(unitCell) || /volume/i.test(rawRow[cols.volIdx] || ''))
    ) {
      continue;
    }

    // Division heading row: has description (or code) without unit & without volume/price
    const hasNumericValues = volVal > 0 || priceVal > 0 || totalVal > 0;
    if (!divCell && descCell && !unitCell && !hasNumericValues) {
      const normalizedDivCode = looksLikeDivisionCode(codeCell)
        ? codeCell
        : `DIV-${divisions.length + 1}`;
      ensureDiv(normalizedDivCode, descCell);
      continue;
    }

    if (!descCell) continue;

    // Explicit division column overrides current division
    const targetDiv = divCell
      ? ensureDiv(undefined, divCell)
      : currentDiv || ensureDiv('DIV-I', defaultDivisionName || 'Pekerjaan Utama');

    const resolvedVolume = volVal > 0 ? volVal : 1;
    let resolvedUnitPrice = priceVal;
    if (resolvedUnitPrice <= 0 && totalVal > 0 && resolvedVolume > 0) {
      resolvedUnitPrice = Math.round(totalVal / resolvedVolume);
    }
    const resolvedTotal =
      totalVal > 0 && priceVal <= 0 ? Math.round(totalVal) : Math.round(resolvedVolume * resolvedUnitPrice);

    let category: ResourceCategory = inferCategory(`${descCell} ${catCell}`);
    if (catCell) {
      if (/material|bahan/.test(catCell)) category = 'material';
      else if (/upah|tenaga/.test(catCell)) category = 'upah';
      else if (/alat|equip/.test(catCell)) category = 'alat';
      else if (/jasa|subkon/.test(catCell)) category = 'jasa';
    }

    const itemCode =
      codeCell && !looksLikeDivisionCode(codeCell)
        ? codeCell
        : `${divisions.indexOf(targetDiv) + 1}.${targetDiv.items.length + 1}`;

    targetDiv.items.push({
      code: itemCode,
      description: descCell,
      unit: unitCell || 'unit',
      volume: resolvedVolume,
      unitPrice: Math.round(resolvedUnitPrice),
      totalPrice: resolvedTotal,
      category,
    });
  }

  const nonEmptyDivisions = divisions.filter((d) => d.items.length > 0);
  if (nonEmptyDivisions.length === 0) {
    warnings.push('Tidak ditemukan item pekerjaan dengan volume/harga yang valid pada tabel.');
  }
  return { divisions: nonEmptyDivisions, metadata };
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code) || 32))
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '));
}

function extractWordStructures(html: string): {
  metadataRows: string[][];
  tables: { heading?: string; rows: string[][] }[];
  rawLines: string[];
} {
  const tables: { heading?: string; rows: string[][] }[] = [];
  const metadataRows: string[][] = [];

  // Capture text before the first table for project metadata & section headings
  const firstTableIdx = html.search(/<table\b/i);
  const preTableHtml = firstTableIdx >= 0 ? html.slice(0, firstTableIdx) : html;
  const preBlocks = preTableHtml.match(/<(?:p|h[1-6]|li)[^>]*>[\s\S]*?<\/(?:p|h[1-6]|li)>/gi) || [];
  for (const blk of preBlocks) {
    const text = stripTags(blk);
    if (text) metadataRows.push([text]);
  }

  // Extract every table along with the closest preceding heading/paragraph
  const tableRegex = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let lastEnd = 0;
  let match: RegExpExecArray | null;
  while ((match = tableRegex.exec(html)) !== null) {
    const betweenHtml = html.slice(lastEnd, match.index);
    lastEnd = match.index + match[0].length;

    const precedingBlocks =
      betweenHtml.match(/<(?:p|h[1-6])[^>]*>[\s\S]*?<\/(?:p|h[1-6])>/gi) || [];
    const headingCandidate =
      precedingBlocks.length > 0 ? stripTags(precedingBlocks[precedingBlocks.length - 1]) : undefined;
    const heading =
      headingCandidate && headingCandidate.length <= 120 && !/:/.test(headingCandidate)
        ? headingCandidate
        : undefined;

    const tableRows: string[][] = [];
    const trRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let trMatch: RegExpExecArray | null;
    while ((trMatch = trRegex.exec(match[1])) !== null) {
      const cells: string[] = [];
      const cellRegex = /<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRegex.exec(trMatch[1])) !== null) {
        cells.push(stripTags(cellMatch[1]));
      }
      if (cells.some((c) => c.length > 0)) {
        tableRows.push(cells);
      }
    }

    if (tableRows.length > 0) {
      // Check if small 2-col table is actually a key-value metadata table
      const isKvMeta =
        tableRows.every((r) => r.length <= 3) &&
        !detectHeaderRow(tableRows) &&
        tableRows.some((r) =>
          /(nama proyek|pekerjaan|klien|lokasi|penanggung jawab|telp|handphone|alamat kantor)/i.test(
            r[0] || '',
          ),
        );
      if (isKvMeta) {
        metadataRows.push(...tableRows);
      } else {
        tables.push({ heading, rows: tableRows });
      }
    }
  }

  const allBlocks = html.match(/<(?:p|h[1-6]|li)[^>]*>[\s\S]*?<\/(?:p|h[1-6]|li)>/gi) || [];
  const rawLines = allBlocks.map((b) => stripTags(b)).filter(Boolean);

  return { metadataRows, tables, rawLines };
}

export async function parseDocumentToRab(params: {
  buffer: Buffer;
  fileName: string;
  sheetName?: string;
}): Promise<ParsedImportResult> {
  const { buffer, fileName, sheetName } = params;
  const lowerName = fileName.toLowerCase();
  const warnings: string[] = [];

  if (lowerName.endsWith('.docx')) {
    const htmlResult = await mammoth.convertToHtml({ buffer });
    const rawResult = await mammoth.extractRawText({ buffer });
    const { metadataRows, tables, rawLines } = extractWordStructures(htmlResult.value);

    const metadata = extractMetadataFromRows(metadataRows, metadataRows.length);
    const divisions: ParsedImportDivision[] = [];

    for (const tbl of tables) {
      const parsed = parseRowsIntoDivisions(tbl.rows, [], tbl.heading);
      Object.assign(metadata, { ...parsed.metadata, ...metadata });
      for (const div of parsed.divisions) {
        divisions.push(div);
      }
    }

    // Fallback: if no tables produced items, parse raw text lines separated by tabs / pipes / semicolons
    if (divisions.length === 0) {
      const textLines = (rawResult.value || rawLines.join('\n'))
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const splitRows = textLines.map((l) =>
        l.includes('\t')
          ? l.split(/\t+/)
          : l.includes('|')
            ? l.split('|').map((s) => s.trim())
            : l.includes(';')
              ? l.split(';').map((s) => s.trim())
              : [l],
      );
      const parsedText = parseRowsIntoDivisions(splitRows, warnings, 'Pekerjaan dari Dokumen Word');
      Object.assign(metadata, { ...parsedText.metadata, ...metadata });
      divisions.push(...parsedText.divisions);
    }

    if (divisions.length === 0) {
      warnings.push(
        'File Word (.docx) tidak memiliki tabel RAB dengan kolom Uraian, Satuan, Volume, dan Harga Satuan.',
      );
    }

    return {
      fileName,
      fileType: 'word',
      sheetNames: ['Dokumen Word'],
      selectedSheet: 'Dokumen Word',
      metadata,
      divisions,
      warnings,
      rawRowsCount: tables.reduce((acc, t) => acc + t.rows.length, 0) || rawLines.length,
    };
  }

  // Excel / CSV parsing via SheetJS
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetNames = workbook.SheetNames;
  if (sheetNames.length === 0) {
    throw new Error('File Excel tidak memiliki worksheet.');
  }

  const targetSheetName =
    sheetName && sheetNames.includes(sheetName)
      ? sheetName
      : sheetNames.find((n) => /(rab|boq|anggaran|rekap|item|pekerjaan)/i.test(n)) || sheetNames[0];

  const sheet = workbook.Sheets[targetSheetName];
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  const rows: string[][] = aoa.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []));

  const parsed = parseRowsIntoDivisions(rows, warnings);

  return {
    fileName,
    fileType: 'excel',
    sheetNames,
    selectedSheet: targetSheetName,
    metadata: parsed.metadata,
    divisions: parsed.divisions,
    warnings,
    rawRowsCount: rows.length,
  };
}

export function buildSampleExcelBuffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const wsData: (string | number)[][] = [
    ['RANCANGAN ANGGARAN BIAYA (TEMPLATE IMPORT SYSTEM)'],
    ['Nama Proyek', 'Pembangunan Fasilitas Gudang & Kantor Operasional'],
    ['Kode Proyek', 'PRJ-IMP-2026-01'],
    ['Pemberi Tugas / Klien', 'PT Nusantara Mandiri'],
    ['Lokasi Proyek', 'Kawasan Industri Cikarang, Jawa Barat'],
    ['Penanggung Jawab Project', 'Ir. Hendra Wijaya, ST'],
    ['Penanggung Jawab Lapangan', 'Agus Pratama'],
    ['No. Telp Kantor', '(021) 555-0192'],
    ['No. Handphone', '0812-3456-7890'],
    ['Alamat Kantor', 'Jl. Jend. Sudirman Kav. 45, Jakarta Selatan'],
    ['PPN (%)', 11],
    [],
    ['Kode', 'Uraian Pekerjaan', 'Satuan', 'Volume', 'Harga Satuan', 'Jumlah Harga', 'Kategori'],
    ['DIV-I', 'Pekerjaan Persiapan & SMK3', '', '', '', '', ''],
    ['1.1', 'Pengukuran, Pematokan & Bowplank Lapangan', 'm2', 450, 35000, 15750000, 'Jasa'],
    ['1.2', 'Perlengkapan Keselamatan Kerja (SMK3) & APD', 'paket', 2, 18500000, 37000000, 'Material'],
    ['DIV-II', 'Pekerjaan Tanah, Pondasi & Struktur Beton', '', '', '', '', ''],
    ['2.1', 'Galian Tanah Pondasi Mekanis Excavator', 'm3', 320, 95000, 30400000, 'Alat'],
    ['2.2', 'Pengecoran Beton Struktur Mutu K-300', 'm3', 180, 1450000, 261000000, 'Material'],
    ['2.3', 'Upah Pembesian & Pemasangan Bekisting Kolom', 'kg', 12500, 19500, 243750000, 'Upah'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(wsData);
  ws['!cols'] = [
    { wch: 12 },
    { wch: 48 },
    { wch: 10 },
    { wch: 12 },
    { wch: 18 },
    { wch: 18 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'RAB Template');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
