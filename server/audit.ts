import crypto from 'crypto';
import type express from 'express';
import fs from 'fs';
import type {
  AhspRecipe,
  AuditActionCategory,
  AuditChangeDetail,
  AuditLogEntry,
  AuthUser,
  RabLineItem,
  RabProject,
  UnitPriceItem,
} from '../src/types/rab.ts';
import { getDataFilePath, safeAtomicWrite } from './storage.ts';

const MAX_AUDIT_ENTRIES = 1000;

function loadLogs(): AuditLogEntry[] {
  const auditFile = getDataFilePath('audit-logs.json');
  if (!fs.existsSync(auditFile)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(auditFile, 'utf-8');
    const parsed = JSON.parse(raw) as AuditLogEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatRupiah(amount: number): string {
  return `Rp ${Math.round(amount).toLocaleString('id-ID')}`;
}

function parseUserAgent(uaRaw: string | undefined): string {
  if (!uaRaw) return 'Peramban Tidak Dikenal';
  let browser = 'Browser';
  if (uaRaw.includes('Edg/')) browser = 'Microsoft Edge';
  else if (uaRaw.includes('Chrome/') && !uaRaw.includes('Chromium/')) browser = 'Google Chrome';
  else if (uaRaw.includes('Firefox/')) browser = 'Mozilla Firefox';
  else if (uaRaw.includes('Safari/') && !uaRaw.includes('Chrome/')) browser = 'Safari';
  else if (uaRaw.includes('node') || uaRaw.includes('undici')) browser = 'API Client';

  let os = '';
  if (uaRaw.includes('Windows')) os = 'Windows';
  else if (uaRaw.includes('Mac OS X') || uaRaw.includes('Macintosh')) os = 'macOS';
  else if (uaRaw.includes('Android')) os = 'Android';
  else if (uaRaw.includes('iPhone') || uaRaw.includes('iPad')) os = 'iOS';
  else if (uaRaw.includes('Linux')) os = 'Linux';

  return os ? `${browser} · ${os}` : browser;
}

export function extractRequestPlace(req: express.Request): {
  location: string;
  ipAddress: string;
  device: string;
} {
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : req.socket.remoteAddress || 'localhost';
  const ipAddress = rawIp.replace(/^::ffff:/, '') || 'localhost';

  const clientTz =
    typeof req.headers['x-client-timezone'] === 'string'
      ? req.headers['x-client-timezone'].trim()
      : '';
  const clientPlaceHint =
    typeof req.headers['x-client-location'] === 'string'
      ? req.headers['x-client-location'].trim()
      : '';
  const geoCity =
    typeof req.headers['x-appengine-city'] === 'string'
      ? req.headers['x-appengine-city'].trim()
      : '';
  const geoCountry =
    typeof req.headers['x-appengine-country'] === 'string'
      ? req.headers['x-appengine-country'].trim()
      : typeof req.headers['cf-ipcountry'] === 'string'
        ? req.headers['cf-ipcountry'].trim()
        : '';

  const locationParts: string[] = [];
  if (clientPlaceHint) locationParts.push(clientPlaceHint);
  if (geoCity || geoCountry) {
    locationParts.push([geoCity, geoCountry].filter(Boolean).join(', '));
  }
  if (clientTz && !locationParts.some((p) => p.includes(clientTz))) {
    locationParts.push(`Zona ${clientTz}`);
  }
  if (locationParts.length === 0) {
    locationParts.push(ipAddress === '127.0.0.1' || ipAddress === '::1' ? 'Akses Lokal Server' : 'Jaringan Web');
  }

  return {
    location: locationParts.join(' · '),
    ipAddress,
    device: parseUserAgent(req.headers['user-agent']),
  };
}

export function diffProjectChanges(prev: RabProject, next: RabProject): AuditChangeDetail[] {
  const changes: AuditChangeDetail[] = [];

  const scalarFields: { key: keyof RabProject; label: string; fmt?: (v: unknown) => string }[] = [
    { key: 'name', label: 'Nama Proyek' },
    { key: 'code', label: 'Kode Proyek' },
    { key: 'sector', label: 'Sektor Proyek' },
    { key: 'subType', label: 'Sub-Jenis Proyek' },
    { key: 'client', label: 'Klien / Pemilik' },
    { key: 'location', label: 'Lokasi Proyek' },
    { key: 'projectPicName', label: 'Penanggung Jawab Project' },
    { key: 'fieldPicName', label: 'Penanggung Jawab Lapangan' },
    { key: 'officePhone', label: 'No. Telp Kantor' },
    { key: 'mobilePhone', label: 'No. Handphone' },
    { key: 'officeAddress', label: 'Alamat Kantor' },
    { key: 'status', label: 'Status Proyek' },
    { key: 'regionalIndex', label: 'Indeks Wilayah (IKW)', fmt: (v) => Number(v).toFixed(2) },
    { key: 'taxPercent', label: 'PPN (%)', fmt: (v) => `${v}%` },
    { key: 'defaultOverheadPercent', label: 'Overhead Default (%)', fmt: (v) => `${v}%` },
    { key: 'startDate', label: 'Tanggal Mulai' },
    { key: 'endDate', label: 'Tanggal Selesai' },
  ];

  for (const field of scalarFields) {
    const oldVal = prev[field.key];
    const newVal = next[field.key];
    if (oldVal !== newVal) {
      const fmt = field.fmt || ((v: unknown) => (v ? String(v) : '-'));
      changes.push({
        field: field.label,
        before: fmt(oldVal),
        after: fmt(newVal),
      });
    }
  }

  const prevDivMap = new Map(prev.divisions.map((d) => [d.id, d]));
  const nextDivMap = new Map(next.divisions.map((d) => [d.id, d]));

  for (const d of next.divisions) {
    const oldDiv = prevDivMap.get(d.id);
    if (!oldDiv) {
      changes.push({
        field: 'Tambah Divisi WBS',
        after: `${d.code} — ${d.name} (${d.items.length} item)`,
      });
    } else {
      if (oldDiv.code !== d.code || oldDiv.name !== d.name) {
        changes.push({
          field: 'Ubah Nama/Kode Divisi',
          before: `${oldDiv.code} — ${oldDiv.name}`,
          after: `${d.code} — ${d.name}`,
        });
      }
      if (
        (oldDiv.terminLabel || '') !== (d.terminLabel || '') ||
        (oldDiv.estimatedDays ?? null) !== (d.estimatedDays ?? null) ||
        (oldDiv.plannedStartDate || '') !== (d.plannedStartDate || '') ||
        (oldDiv.plannedEndDate || '') !== (d.plannedEndDate || '')
      ) {
        const fmtTerm = (div: typeof d) =>
          `${div.terminLabel || '-'} · ${div.estimatedDays ?? '-'} hari (${div.plannedStartDate || '-'} s/d ${div.plannedEndDate || '-'})`;
        changes.push({
          field: `Termin & Estimasi Waktu (${d.code})`,
          before: fmtTerm(oldDiv),
          after: fmtTerm(d),
        });
      }
      if (
        (oldDiv.projectPicName || '') !== (d.projectPicName || '') ||
        (oldDiv.fieldPicName || '') !== (d.fieldPicName || '') ||
        (oldDiv.officePhone || '') !== (d.officePhone || '') ||
        (oldDiv.mobilePhone || '') !== (d.mobilePhone || '') ||
        (oldDiv.officeAddress || '') !== (d.officeAddress || '')
      ) {
        const fmtPic = (div: typeof d) =>
          `PJ Project: ${div.projectPicName || '-'} · PJ Lapangan: ${div.fieldPicName || '-'} · Telp Kantor: ${div.officePhone || '-'} · HP: ${div.mobilePhone || '-'} · Alamat: ${div.officeAddress || '-'}`;
        changes.push({
          field: `PIC & Kontak Divisi (${d.code})`,
          before: fmtPic(oldDiv),
          after: fmtPic(d),
        });
      }
      const oldItems = new Map<string, RabLineItem>(oldDiv.items.map((i) => [i.id, i]));
      const nextItems = new Map<string, RabLineItem>(d.items.map((i) => [i.id, i]));

      for (const item of d.items) {
        const oldItem = oldItems.get(item.id);
        if (!oldItem) {
          changes.push({
            field: `Tambah Item (${d.code})`,
            after: `${item.code} ${item.description} (${item.volume} ${item.unit})`,
          });
          continue;
        }
        const itemDiffs: string[] = [];
        const beforeParts: string[] = [];
        const afterParts: string[] = [];
        if (oldItem.description !== item.description) {
          itemDiffs.push('Uraian');
          beforeParts.push(oldItem.description);
          afterParts.push(item.description);
        }
        if (oldItem.volume !== item.volume) {
          itemDiffs.push('Volume');
          beforeParts.push(`${oldItem.volume} ${oldItem.unit}`);
          afterParts.push(`${item.volume} ${item.unit}`);
        }
        if (oldItem.unit !== item.unit) {
          itemDiffs.push('Satuan');
          beforeParts.push(oldItem.unit);
          afterParts.push(item.unit);
        }
        if (oldItem.physicalProgress !== item.physicalProgress) {
          itemDiffs.push('Progres Fisik');
          beforeParts.push(`${oldItem.physicalProgress}%`);
          afterParts.push(`${item.physicalProgress}%`);
        }
        if (oldItem.actualCost !== item.actualCost) {
          itemDiffs.push('Realisasi Biaya');
          beforeParts.push(formatRupiah(oldItem.actualCost));
          afterParts.push(formatRupiah(item.actualCost));
        }
        if (oldItem.customUnitPrice !== item.customUnitPrice) {
          itemDiffs.push('Harga Satuan Manual');
          beforeParts.push(formatRupiah(oldItem.customUnitPrice || 0));
          afterParts.push(formatRupiah(item.customUnitPrice || 0));
        }
        if (oldItem.overheadPercent !== item.overheadPercent) {
          itemDiffs.push('Overhead');
          beforeParts.push(`${oldItem.overheadPercent}%`);
          afterParts.push(`${item.overheadPercent}%`);
        }
        if (oldItem.sourceType !== item.sourceType || oldItem.sourceId !== item.sourceId) {
          itemDiffs.push('Sumber Harga');
          beforeParts.push(oldItem.sourceType);
          afterParts.push(item.sourceType);
        }
        if (itemDiffs.length > 0) {
          changes.push({
            field: `Edit Item ${item.code} (${itemDiffs.join(', ')})`,
            before: beforeParts.join(' · '),
            after: afterParts.join(' · '),
          });
        }
      }

      for (const oldItem of oldDiv.items) {
        if (!nextItems.has(oldItem.id)) {
          changes.push({
            field: `Hapus Item (${d.code})`,
            before: `${oldItem.code} ${oldItem.description}`,
          });
        }
      }
    }
  }

  for (const oldDiv of prev.divisions) {
    if (!nextDivMap.has(oldDiv.id)) {
      changes.push({
        field: 'Hapus Divisi WBS',
        before: `${oldDiv.code} — ${oldDiv.name}`,
      });
    }
  }

  if (JSON.stringify(prev.sCurve) !== JSON.stringify(next.sCurve)) {
    const lastPrev = prev.sCurve[prev.sCurve.length - 1];
    const lastNext = next.sCurve[next.sCurve.length - 1];
    changes.push({
      field: 'Periode Kurva-S & Progres',
      before: lastPrev
        ? `${prev.sCurve.length} periode (Realisasi akhir ${lastPrev.earnedPercent}%)`
        : `${prev.sCurve.length} periode`,
      after: lastNext
        ? `${next.sCurve.length} periode (Realisasi akhir ${lastNext.earnedPercent}%)`
        : `${next.sCurve.length} periode`,
    });
  }

  if (changes.length === 0) {
    changes.push({ field: 'Simpan Proyek', after: 'Tidak ada perubahan nilai field' });
  }

  return changes;
}

export function diffUnitPriceChanges(prev: UnitPriceItem, next: UnitPriceItem): AuditChangeDetail[] {
  const changes: AuditChangeDetail[] = [];
  if (prev.name !== next.name) changes.push({ field: 'Nama Material/Jasa', before: prev.name, after: next.name });
  if (prev.code !== next.code) changes.push({ field: 'Kode', before: prev.code, after: next.code });
  if (prev.category !== next.category) changes.push({ field: 'Kategori', before: prev.category, after: next.category });
  if (prev.unit !== next.unit) changes.push({ field: 'Satuan', before: prev.unit, after: next.unit });
  if (prev.basePrice !== next.basePrice) {
    changes.push({
      field: 'Harga Satuan Dasar',
      before: formatRupiah(prev.basePrice),
      after: formatRupiah(next.basePrice),
    });
  }
  if (prev.supplier !== next.supplier) changes.push({ field: 'Pemasok', before: prev.supplier, after: next.supplier });
  if ((prev.vendorName || '') !== (next.vendorName || '')) {
    changes.push({
      field: 'Vendor Terkait',
      before: prev.vendorName || '-',
      after: next.vendorName || '-',
    });
  }
  if (prev.regionNote !== next.regionNote) changes.push({ field: 'Wilayah', before: prev.regionNote, after: next.regionNote });
  if (changes.length === 0) {
    changes.push({ field: 'Harga Satuan', after: `${next.code} (${formatRupiah(next.basePrice)})` });
  }
  return changes;
}

export function diffAhspChanges(prev: AhspRecipe, next: AhspRecipe): AuditChangeDetail[] {
  const changes: AuditChangeDetail[] = [];
  if (prev.name !== next.name) changes.push({ field: 'Nama Analisa', before: prev.name, after: next.name });
  if (prev.code !== next.code) changes.push({ field: 'Kode AHSP', before: prev.code, after: next.code });
  if (prev.outputUnit !== next.outputUnit) changes.push({ field: 'Satuan Output', before: prev.outputUnit, after: next.outputUnit });
  if (prev.overheadPercent !== next.overheadPercent) {
    changes.push({
      field: 'Overhead & Profit',
      before: `${prev.overheadPercent}%`,
      after: `${next.overheadPercent}%`,
    });
  }
  if (JSON.stringify(prev.components) !== JSON.stringify(next.components)) {
    changes.push({
      field: 'Komposisi Koefisien',
      before: `${prev.components.length} komponen`,
      after: `${next.components.length} komponen diperbarui`,
    });
  }
  if (prev.notes !== next.notes) {
    changes.push({ field: 'Catatan Teknis', before: prev.notes || '-', after: next.notes || '-' });
  }
  if (changes.length === 0) {
    changes.push({ field: 'Simpan Resep AHSP', after: next.name });
  }
  return changes;
}

export class AuditStore {
  logs: AuditLogEntry[];
  private onRecordListeners: Array<(entry: AuditLogEntry) => void> = [];

  constructor() {
    this.logs = loadLogs();
  }

  reloadFromDisk(): void {
    this.logs = loadLogs();
  }

  onRecord(listener: (entry: AuditLogEntry) => void): () => void {
    this.onRecordListeners.push(listener);
    return () => {
      this.onRecordListeners = this.onRecordListeners.filter((l) => l !== listener);
    };
  }

  record(params: {
    user: AuthUser;
    req: express.Request;
    category: AuditActionCategory;
    action: string;
    targetName: string;
    changes?: AuditChangeDetail[];
    dualControlRequestId?: string;
    makerUsername?: string;
    makerFullName?: string;
    makerSubmittedAt?: string;
    checkerUsername?: string;
    checkerFullName?: string;
    checkerReviewedAt?: string;
  }): AuditLogEntry {
    const place = extractRequestPlace(params.req);
    const entry: AuditLogEntry = {
      id: `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      userId: params.user.id,
      username: params.user.username,
      fullName: params.user.fullName,
      role: params.user.role,
      category: params.category,
      action: params.action,
      targetName: params.targetName,
      location: place.location,
      ipAddress: place.ipAddress,
      device: place.device,
      changes: params.changes || [],
      ...(params.dualControlRequestId ? { dualControlRequestId: params.dualControlRequestId } : {}),
      ...(params.makerUsername ? { makerUsername: params.makerUsername } : {}),
      ...(params.makerFullName ? { makerFullName: params.makerFullName } : {}),
      ...(params.makerSubmittedAt ? { makerSubmittedAt: params.makerSubmittedAt } : {}),
      ...(params.checkerUsername ? { checkerUsername: params.checkerUsername } : {}),
      ...(params.checkerFullName ? { checkerFullName: params.checkerFullName } : {}),
      ...(params.checkerReviewedAt ? { checkerReviewedAt: params.checkerReviewedAt } : {}),
    };
    this.logs = [entry, ...this.logs].slice(0, MAX_AUDIT_ENTRIES);
    safeAtomicWrite(getDataFilePath('audit-logs.json'), this.logs);
    for (const listener of this.onRecordListeners) {
      try {
        listener(entry);
      } catch {
        // Ignore subscriber error
      }
    }
    return entry;
  }

  list(): AuditLogEntry[] {
    return this.logs;
  }
}
