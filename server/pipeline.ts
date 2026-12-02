import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AuthUser,
  PipelineAttachment,
  PipelineDeal,
  PipelineStage,
  PipelineStatusHistoryEntry,
} from '../src/types/rab.ts';
import { getDataFilePath, getWritableDataDir, safeAtomicWrite } from './storage.ts';

const ALLOWED_PIPELINE_DOC_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
]);

const MAX_PIPELINE_DOC_BYTES = 10 * 1024 * 1024; // 10 MB

function getPipelineAttachmentsDir(): string {
  const dir = path.join(getWritableDataDir(), 'pipeline-attachments');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function addDaysIso(baseDate: Date, offsetDays: number): string {
  const d = new Date(baseDate.getTime());
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function createInitialPipelineDeals(): PipelineDeal[] {
  const now = new Date();
  const year = now.getFullYear();
  const nowIso = now.toISOString();
  const createdDay = addDaysIso(now, -21);

  return [
    {
      id: 'pip-seed-001',
      prospectCode: `PIP-${year}-001`,
      clientName: 'PT Sentosa Properti Nusantara',
      projectName: 'Pembangunan Gedung Kantor & Show Unit 6 Lantai BSD',
      sector: 'construction',
      location: 'Tangerang Selatan, Banten',
      estimatedValue: 18500000000,
      winProbability: 30,
      targetClosingDate: addDaysIso(now, 24),
      picName: 'Hendra Wijaya (Marketing)',
      stage: 'lead',
      notes: 'Undangan tender terbatas; jadwal aanwijzing minggu depan.',
      torAttachments: [],
      statusHistory: [
        {
          id: 'psh-seed-001',
          timestamp: createdDay + 'T09:15:00.000Z',
          actorUsername: 'admin',
          actorFullName: 'Administrator Utama',
          actorRole: 'Administrator',
          toStage: 'lead',
          eventType: 'created',
          note: 'Prospek tender swasta didaftarkan dari undangan RFP klien.',
        },
      ],
      createdByUsername: 'admin',
      createdByName: 'Administrator Utama',
      createdAt: createdDay + 'T09:15:00.000Z',
      updatedAt: nowIso,
    },
    {
      id: 'pip-seed-002',
      prospectCode: `PIP-${year}-002`,
      clientName: 'Dinas Pekerjaan Umum & Penataan Ruang Prov. Jabar',
      projectName: 'Peningkatan Ruas Jalan & Jembatan Beton Akses Industri Subang',
      sector: 'infrastructure',
      location: 'Kab. Subang, Jawa Barat',
      estimatedValue: 12400000000,
      winProbability: 60,
      targetClosingDate: addDaysIso(now, 8),
      picName: 'Rina Kusuma (Estimator)',
      stage: 'survey_quotation',
      notes: 'Survey elevasi lapangan selesai; menunggu finalisasi penawaran harga beton K-350.',
      torAttachments: [],
      statusHistory: [
        {
          id: 'psh-seed-002a',
          timestamp: addDaysIso(now, -16) + 'T10:00:00.000Z',
          actorUsername: 'estimator',
          actorFullName: 'Tim Estimator Senior',
          actorRole: 'Estimator',
          toStage: 'lead',
          eventType: 'created',
          note: 'Paket tender LPSE terverifikasi masuk shortlist.',
        },
        {
          id: 'psh-seed-002b',
          timestamp: addDaysIso(now, -9) + 'T14:30:00.000Z',
          actorUsername: 'estimator',
          actorFullName: 'Tim Estimator Senior',
          actorRole: 'Estimator',
          fromStage: 'lead',
          toStage: 'survey_quotation',
          eventType: 'stage_changed',
          note: 'Tim teknis telah melakukan survey lokasi dan penyusunan BoQ.',
        },
      ],
      createdByUsername: 'estimator',
      createdByName: 'Tim Estimator Senior',
      createdAt: addDaysIso(now, -16) + 'T10:00:00.000Z',
      updatedAt: nowIso,
    },
    {
      id: 'pip-seed-003',
      prospectCode: `PIP-${year}-003`,
      clientName: 'PT Energi Surya Pratama',
      projectName: 'Instalasi PLTS Atap 1,5 MWp & Gardu Panel Kawasan Cikarang',
      sector: 'epc_energy',
      location: 'Cikarang, Kab. Bekasi',
      estimatedValue: 9650000000,
      winProbability: 80,
      targetClosingDate: addDaysIso(now, 5),
      picName: 'Hendra Wijaya (Marketing)',
      stage: 'negotiation',
      notes: 'Klarifikasi teknis selesai; negosiasi termin DP 20% dan jadwal pengiriman inverter.',
      torAttachments: [],
      statusHistory: [
        {
          id: 'psh-seed-003a',
          timestamp: addDaysIso(now, -25) + 'T08:40:00.000Z',
          actorUsername: 'admin',
          actorFullName: 'Administrator Utama',
          actorRole: 'Administrator',
          toStage: 'lead',
          eventType: 'created',
          note: 'Permintaan penawaran EPC energi terbarukan diterima.',
        },
        {
          id: 'psh-seed-003b',
          timestamp: addDaysIso(now, -14) + 'T11:20:00.000Z',
          actorUsername: 'estimator',
          actorFullName: 'Tim Estimator Senior',
          actorRole: 'Estimator',
          fromStage: 'survey_quotation',
          toStage: 'negotiation',
          eventType: 'stage_changed',
          note: 'Penawaran resmi dikirim dan masuk shortlist 2 besar negosiasi.',
        },
      ],
      createdByUsername: 'admin',
      createdByName: 'Administrator Utama',
      createdAt: addDaysIso(now, -25) + 'T08:40:00.000Z',
      updatedAt: nowIso,
    },
    {
      id: 'pip-seed-004',
      prospectCode: `PIP-${year}-004`,
      clientName: 'PT Graha Medika Utama',
      projectName: 'Pembangunan Gedung Rawat Inap & Utilitas RS Terpadu 4 Lantai',
      sector: 'construction',
      location: 'Jakarta Selatan',
      estimatedValue: 14800000000,
      winProbability: 100,
      targetClosingDate: addDaysIso(now, -4),
      picName: 'Rina Kusuma (Estimator)',
      stage: 'won',
      notes: 'Kontrak SPK ditandatangani resmi; proyek aktif berjalan pada portofolio eksekusi.',
      torAttachments: [],
      wonConvertedProjectId: 'proj-gedung-kantor',
      linkedRabProjectId: 'proj-gedung-kantor',
      approvalStatus: 'approved',
      statusHistory: [
        {
          id: 'psh-seed-004a',
          timestamp: addDaysIso(now, -40) + 'T09:00:00.000Z',
          actorUsername: 'admin',
          actorFullName: 'Administrator Utama',
          actorRole: 'Administrator',
          toStage: 'lead',
          eventType: 'created',
          note: 'Prospek tender konstruksi rumah sakit.',
        },
        {
          id: 'psh-seed-004b',
          timestamp: addDaysIso(now, -4) + 'T16:10:00.000Z',
          actorUsername: 'estimator',
          actorFullName: 'Tim Estimator Senior',
          actorRole: 'Estimator',
          fromStage: 'negotiation',
          toStage: 'won',
          eventType: 'won_approved',
          note: 'SPK resmi terbit dan disahkan ke proyek aktif.',
        },
      ],
      createdByUsername: 'admin',
      createdByName: 'Administrator Utama',
      createdAt: addDaysIso(now, -40) + 'T09:00:00.000Z',
      updatedAt: addDaysIso(now, -4) + 'T16:10:00.000Z',
    },
    {
      id: 'pip-seed-005',
      prospectCode: `PIP-${year}-005`,
      clientName: 'PT Tambang Jaya Mandiri',
      projectName: 'Pengadaan & Pemasangan Conveyor Batu Bara Jalur B',
      sector: 'mining',
      location: 'Kutai Kartanegara, Kaltim',
      estimatedValue: 6200000000,
      winProbability: 0,
      targetClosingDate: addDaysIso(now, -12),
      picName: 'Hendra Wijaya (Marketing)',
      stage: 'lost',
      lostReason: 'Klien menunda ekspansi jalur hauling hingga kuartal berikutnya.',
      notes: 'Diarsipkan sebagai bahan evaluasi harga satuan sektor pertambangan.',
      torAttachments: [],
      statusHistory: [
        {
          id: 'psh-seed-005a',
          timestamp: addDaysIso(now, -32) + 'T09:30:00.000Z',
          actorUsername: 'admin',
          actorFullName: 'Administrator Utama',
          actorRole: 'Administrator',
          toStage: 'lead',
          eventType: 'created',
          note: 'Undangan RFP pengadaan conveyor pertambangan.',
        },
        {
          id: 'psh-seed-005b',
          timestamp: addDaysIso(now, -12) + 'T17:00:00.000Z',
          actorUsername: 'admin',
          actorFullName: 'Administrator Utama',
          actorRole: 'Administrator',
          fromStage: 'negotiation',
          toStage: 'lost',
          eventType: 'stage_changed',
          note: 'Tender dibatalkan klien (penundaan belanja modal).',
        },
      ],
      createdByUsername: 'admin',
      createdByName: 'Administrator Utama',
      createdAt: addDaysIso(now, -32) + 'T09:30:00.000Z',
      updatedAt: addDaysIso(now, -12) + 'T17:00:00.000Z',
    },
  ];
}

function loadDeals(): PipelineDeal[] {
  const filePath = getDataFilePath('pipeline-deals.json');
  if (!fs.existsSync(filePath)) {
    const initial = createInitialPipelineDeals();
    safeAtomicWrite(filePath, initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as PipelineDeal[];
    if (Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // fallback below
  }
  const initial = createInitialPipelineDeals();
  safeAtomicWrite(filePath, initial);
  return initial;
}

export class PipelineStore {
  private filePath: string;
  private deals: PipelineDeal[];

  constructor() {
    this.filePath = getDataFilePath('pipeline-deals.json');
    this.deals = loadDeals();
  }

  private save(): void {
    safeAtomicWrite(this.filePath, this.deals);
  }

  reloadFromDisk(): void {
    this.deals = loadDeals();
  }

  list(): PipelineDeal[] {
    return this.deals;
  }

  getById(id: string): PipelineDeal | undefined {
    return this.deals.find((d) => d.id === id);
  }

  nextProspectCode(year = new Date().getFullYear()): string {
    const prefix = `PIP-${year}-`;
    let maxSeq = 0;
    for (const deal of this.deals) {
      if (deal.prospectCode?.startsWith(prefix)) {
        const num = Number.parseInt(deal.prospectCode.slice(prefix.length), 10);
        if (Number.isFinite(num) && num > maxSeq) {
          maxSeq = num;
        }
      }
    }
    return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
  }

  saveAttachmentFile(params: {
    docType: 'tor' | 'spk';
    fileName: string;
    mimeType?: string;
    base64Content: string;
    uploadedBy: AuthUser;
    notes?: string;
  }): PipelineAttachment {
    const safeOrig = path.basename(params.fileName || '').trim();
    const ext = path.extname(safeOrig).toLowerCase();
    if (!safeOrig || !ALLOWED_PIPELINE_DOC_EXTENSIONS.has(ext)) {
      throw new Error(
        `Format file ${ext || '(tanpa ekstensi)'} tidak diizinkan. Gunakan PDF, Gambar (PNG/JPG/WEBP), Word, atau Excel.`,
      );
    }

    const cleanBase64 = params.base64Content.includes(',')
      ? params.base64Content.split(',').slice(1).join(',')
      : params.base64Content;
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_PIPELINE_DOC_BYTES) {
      throw new Error('Ukuran berkas tidak valid atau melebihi batas maksimum 10 MB.');
    }

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const cleanName = safeOrig.replace(/[^a-zA-Z0-9._-]/g, '_');
    const id = `pdoc-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const storedFileName = `${id}_${cleanName}`;
    const destPath = this.resolveAttachmentPath(storedFileName);
    fs.writeFileSync(destPath, buffer);

    return {
      id,
      docType: params.docType,
      fileName: safeOrig,
      storedFileName,
      mimeType: params.mimeType || 'application/octet-stream',
      sizeBytes: buffer.length,
      sha256,
      uploadedAt: new Date().toISOString(),
      uploadedByUsername: params.uploadedBy.username,
      uploadedByName: params.uploadedBy.fullName,
      ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
    };
  }

  resolveAttachmentPath(storedFileName: string): string {
    const baseDir = path.resolve(getPipelineAttachmentsDir());
    const safeName = path.basename(storedFileName);
    const resolved = path.resolve(baseDir, safeName);
    if (!resolved.startsWith(baseDir + path.sep)) {
      throw new Error('Jalur berkas lampiran pipeline tidak valid.');
    }
    return resolved;
  }

  deleteAttachmentFile(storedFileName: string | undefined): void {
    if (!storedFileName) return;
    try {
      const target = this.resolveAttachmentPath(storedFileName);
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  create(
    input: Omit<
      PipelineDeal,
      | 'id'
      | 'prospectCode'
      | 'torAttachments'
      | 'statusHistory'
      | 'createdByUsername'
      | 'createdByName'
      | 'createdAt'
      | 'updatedAt'
    > & { torAttachments?: PipelineAttachment[] },
    actor: AuthUser,
    initialNote?: string,
  ): PipelineDeal {
    const nowIso = new Date().toISOString();
    const prospectCode = this.nextProspectCode();
    const historyEntry: PipelineStatusHistoryEntry = {
      id: `psh-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: nowIso,
      actorUsername: actor.username,
      actorFullName: actor.fullName,
      actorRole: actor.role,
      toStage: input.stage,
      eventType: 'created',
      note: initialNote?.trim() || `Prospek ${prospectCode} dibuat pada tahap ${input.stage}.`,
    };
    const deal: PipelineDeal = {
      ...input,
      id: `pip-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      prospectCode,
      torAttachments: input.torAttachments || [],
      statusHistory: [historyEntry],
      createdByUsername: actor.username,
      createdByName: actor.fullName,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.deals = [deal, ...this.deals];
    this.save();
    return deal;
  }

  update(
    id: string,
    patch: Partial<PipelineDeal>,
    actor: AuthUser,
    options?: {
      eventType?: PipelineStatusHistoryEntry['eventType'];
      historyNote?: string;
    },
  ): PipelineDeal {
    const idx = this.deals.findIndex((d) => d.id === id);
    if (idx === -1) {
      throw new Error('Entri prospek pipeline tidak ditemukan.');
    }
    const prev = this.deals[idx];
    const nowIso = new Date().toISOString();
    const nextStage: PipelineStage = patch.stage ?? prev.stage;
    const stageChanged = nextStage !== prev.stage;

    const historyEntry: PipelineStatusHistoryEntry = {
      id: `psh-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: nowIso,
      actorUsername: actor.username,
      actorFullName: actor.fullName,
      actorRole: actor.role,
      ...(stageChanged ? { fromStage: prev.stage } : {}),
      toStage: nextStage,
      eventType: options?.eventType || (stageChanged ? 'stage_changed' : 'updated'),
      note:
        options?.historyNote?.trim() ||
        (stageChanged
          ? `Perpindahan tahap dari ${prev.stage} ke ${nextStage}`
          : 'Pembaruan data prospek pipeline'),
    };

    const next: PipelineDeal = {
      ...prev,
      ...patch,
      id: prev.id,
      prospectCode: prev.prospectCode,
      createdAt: prev.createdAt,
      createdByUsername: prev.createdByUsername,
      createdByName: prev.createdByName,
      updatedAt: nowIso,
      statusHistory: [historyEntry, ...prev.statusHistory].slice(0, 100),
    };
    this.deals[idx] = next;
    this.save();
    return next;
  }

  linkDraftRab(
    dealId: string,
    rabProjectId: string,
    estimatedValue: number,
    actor: AuthUser,
    projectCode?: string,
  ): PipelineDeal {
    const deal = this.getById(dealId);
    if (!deal) {
      throw new Error('Entri prospek pipeline tidak ditemukan.');
    }
    return this.update(
      dealId,
      {
        linkedRabProjectId: rabProjectId,
        estimatedValue: Math.max(0, Math.round(estimatedValue)),
      },
      actor,
      {
        eventType: 'rab_draft_linked',
        historyNote: `Draf RAB penawaran ${projectCode || rabProjectId} ditautkan ke pipeline`,
      },
    );
  }

  syncValueFromRab(
    dealId: string,
    estimatedValue: number,
    actor: AuthUser,
    projectCode?: string,
  ): PipelineDeal | undefined {
    const deal = this.getById(dealId);
    if (!deal) return undefined;
    const rounded = Math.max(0, Math.round(estimatedValue));
    if (deal.estimatedValue === rounded) return deal;
    return this.update(
      dealId,
      { estimatedValue: rounded },
      actor,
      {
        eventType: 'rab_value_synced',
        historyNote: `Nilai estimasi otomatis tersinkron dari ${projectCode || 'RAB'}: Rp ${rounded.toLocaleString('id-ID')}`,
      },
    );
  }

  markPendingWonApproval(
    dealId: string,
    reqId: string,
    actor: AuthUser,
    note?: string,
  ): PipelineDeal {
    return this.update(
      dealId,
      {
        approvalStatus: 'pending_approval',
        dualControlRequestId: reqId,
      },
      actor,
      {
        eventType: 'won_submitted',
        historyNote: note || 'Pengajuan konversi ke Won + lampiran SPK dikirim ke Dual Control Approval.',
      },
    );
  }

  applyWonApprovalDecision(
    dealId: string,
    params: {
      decision: 'approve' | 'reject';
      spkAttachment?: PipelineAttachment;
      wonConvertedProjectId?: string;
      linkedRabProjectId?: string;
      reviewer: AuthUser;
      note?: string;
    },
  ): PipelineDeal {
    const deal = this.getById(dealId);
    if (!deal) {
      throw new Error('Entri prospek pipeline tidak ditemukan.');
    }
    if (params.decision === 'approve') {
      return this.update(
        dealId,
        {
          stage: 'won',
          winProbability: 100,
          approvalStatus: 'approved',
          ...(params.spkAttachment ? { spkAttachment: params.spkAttachment } : {}),
          ...(params.wonConvertedProjectId
            ? { wonConvertedProjectId: params.wonConvertedProjectId }
            : {}),
          ...(params.linkedRabProjectId
            ? { linkedRabProjectId: params.linkedRabProjectId }
            : {}),
        },
        params.reviewer,
        {
          eventType: 'won_approved',
          historyNote:
            params.note ||
            'Konversi Won disetujui Checker Dual Control dan diaktifkan menjadi proyek kontrak berjalan.',
        },
      );
    }

    return this.update(
      dealId,
      {
        approvalStatus: 'rejected',
      },
      params.reviewer,
      {
        eventType: 'won_rejected',
        historyNote: params.note || 'Pengajuan konversi Won ditolak oleh Checker Dual Control.',
      },
    );
  }

  addTorAttachment(
    dealId: string,
    attachment: PipelineAttachment,
    actor: AuthUser,
  ): PipelineDeal {
    const deal = this.getById(dealId);
    if (!deal) {
      throw new Error('Entri prospek pipeline tidak ditemukan.');
    }
    return this.update(
      dealId,
      {
        torAttachments: [attachment, ...(deal.torAttachments || [])],
      },
      actor,
      {
        eventType: 'attachment_added',
        historyNote: `Mengunggah dokumen tender/TOR: ${attachment.fileName}`,
      },
    );
  }

  delete(id: string): PipelineDeal {
    const target = this.getById(id);
    if (!target) {
      throw new Error('Entri prospek pipeline tidak ditemukan.');
    }
    for (const att of target.torAttachments || []) {
      this.deleteAttachmentFile(att.storedFileName);
    }
    if (target.spkAttachment) {
      this.deleteAttachmentFile(target.spkAttachment.storedFileName);
    }
    this.deals = this.deals.filter((d) => d.id !== id);
    this.save();
    return target;
  }

  restoreDeals(nextDeals: PipelineDeal[] | undefined): PipelineDeal[] {
    if (!Array.isArray(nextDeals)) return this.deals;
    this.deals = nextDeals;
    this.save();
    return this.deals;
  }
}
