import { AlertTriangle, X } from 'lucide-react';
import { useState } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { ProjectSector, RabProject, WbsDivision } from '../types/rab.ts';
import { validateProjectInput } from '../utils/validation.ts';

interface NewProjectModalProps {
  onClose: () => void;
  onCreateProject: (project: Omit<RabProject, 'id' | 'updatedAt'>) => Promise<void>;
}

const SECTOR_TEMPLATES: Record<ProjectSector, WbsDivision[]> = {
  construction: [
    {
      id: 'tpl-c1',
      code: 'DIV-I',
      name: 'Pekerjaan Persiapan, Pengukuran & SMK3',
      items: [
        {
          id: 'tpl-ci1',
          code: '1.1',
          description: 'Perlengkapan Keselamatan Kerja (SMK3) & APD Standar',
          unit: 'paket',
          volume: 2,
          sourceType: 'unit_price',
          sourceId: 'up-pbj-k3',
          overheadPercent: 5,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
    {
      id: 'tpl-c2',
      code: 'DIV-II',
      name: 'Pekerjaan Tanah, Pondasi & Struktur Beton',
      items: [
        {
          id: 'tpl-ci2',
          code: '2.1',
          description: 'Galian Tanah Pondasi Mekanis Excavator',
          unit: 'm3',
          volume: 500,
          sourceType: 'ahsp',
          sourceId: 'ahsp-con-galian',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
        {
          id: 'tpl-ci3',
          code: '2.2',
          description: 'Pengecoran Beton Struktur Mutu K-300',
          unit: 'm3',
          volume: 220,
          sourceType: 'ahsp',
          sourceId: 'ahsp-con-beton-k300',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
  ],
  infrastructure: [
    {
      id: 'tpl-i1',
      code: 'DIV-1',
      name: 'Pekerjaan Persiapan, Drainase & Lapis Pondasi Agregat',
      items: [
        {
          id: 'tpl-ii1',
          code: '1.1',
          description: 'Penghamparan Lapis Pondasi Agregat Kelas A (Base Course)',
          unit: 'm3',
          volume: 1200,
          sourceType: 'unit_price',
          sourceId: 'up-inf-lpa',
          overheadPercent: 10,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
    {
      id: 'tpl-i2',
      code: 'DIV-2',
      name: 'Pekerjaan Perkerasan Aspal Hotmix & Marka Jalan',
      items: [
        {
          id: 'tpl-ii2',
          code: '2.1',
          description: 'Penghamparan & Pemadatan Aspal Hotmix AC-WC (Tebal 5 cm)',
          unit: 'm2',
          volume: 8500,
          sourceType: 'ahsp',
          sourceId: 'ahsp-inf-hotmix',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
  ],
  mining: [
    {
      id: 'tpl-m1',
      code: 'DIV-A',
      name: 'Land Clearing, Topsoil & Mobilisasi Fleet',
      items: [
        {
          id: 'tpl-mi1',
          code: 'A.1',
          description: 'Land Clearing & Pengupasan Topsoil (Dozer D85ESS)',
          unit: 'Ha',
          volume: 25,
          sourceType: 'ahsp',
          sourceId: 'ahsp-min-clearing',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
    {
      id: 'tpl-m2',
      code: 'DIV-B',
      name: 'Drilling, Blasting & Overburden Stripping',
      items: [
        {
          id: 'tpl-mi2',
          code: 'B.1',
          description: 'Pengupasan & Pengangkutan Overburden ke Disposal',
          unit: 'BCM',
          volume: 250000,
          sourceType: 'ahsp',
          sourceId: 'ahsp-min-ob-strip',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
  ],
  epc_energy: [
    {
      id: 'tpl-e1',
      code: 'EPC-1',
      name: 'Pengadaan Peralatan Utama Tegangan Menengah (20kV)',
      items: [
        {
          id: 'tpl-ei1',
          code: 'E1.1',
          description: 'Pengadaan Panel Kubikel Tegangan Menengah 20kV',
          unit: 'set',
          volume: 4,
          sourceType: 'unit_price',
          sourceId: 'up-epc-kubikel',
          overheadPercent: 8,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
    {
      id: 'tpl-e2',
      code: 'EPC-2',
      name: 'Instalasi Kabel Power MV, Terminasi & Pengujian Komisioning',
      items: [
        {
          id: 'tpl-ei2',
          code: 'E2.1',
          description: 'Galian, Penarikan & Terminasi Kabel Power N2XSY 20kV',
          unit: 'meter',
          volume: 850,
          sourceType: 'ahsp',
          sourceId: 'ahsp-epc-kabel',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
  ],
  procurement: [
    {
      id: 'tpl-p1',
      code: 'PAKET-1',
      name: 'Pengadaan Perangkat Utama (Barang)',
      items: [
        {
          id: 'tpl-pi1',
          code: 'P1.1',
          description: 'Pengadaan Server Enterprise Rack 2U Dual Xeon',
          unit: 'unit',
          volume: 4,
          sourceType: 'unit_price',
          sourceId: 'up-pbj-server',
          overheadPercent: 5,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
    {
      id: 'tpl-p2',
      code: 'PAKET-2',
      name: 'Jasa Instalasi, Integrasi & Commissioning',
      items: [
        {
          id: 'tpl-pi2',
          code: 'P2.1',
          description: 'Jasa Instalasi & Commissioning Rack Server & Core Switch',
          unit: 'paket',
          volume: 4,
          sourceType: 'ahsp',
          sourceId: 'ahsp-pbj-rack-install',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
  ],
  it_digital: [
    {
      id: 'tpl-t1',
      code: 'IT-1',
      name: 'Pengembangan Sistem Aplikasi & Integrasi API',
      items: [
        {
          id: 'tpl-ti1',
          code: 'T1.1',
          description: 'Pengembangan, Integrasi API & UAT Modul Aplikasi Enterprise',
          unit: 'modul',
          volume: 6,
          sourceType: 'ahsp',
          sourceId: 'ahsp-it-modul',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
    {
      id: 'tpl-t2',
      code: 'IT-2',
      name: 'Infrastruktur Cloud, Keamanan & Lisensi Operasional',
      items: [
        {
          id: 'tpl-ti2',
          code: 'T2.1',
          description: 'Paket Infrastruktur Cloud HA, Backup & Security WAF (1 Tahun)',
          unit: 'paket',
          volume: 1,
          sourceType: 'unit_price',
          sourceId: 'up-it-cloud',
          overheadPercent: 5,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
  ],
  maintenance: [
    {
      id: 'tpl-o1',
      code: 'OM-1',
      name: 'Pemeliharaan Preventif, Inspeksi & Kalibrasi Berkala',
      items: [
        {
          id: 'tpl-oi1',
          code: 'O1.1',
          description: 'Paket Pemeliharaan Preventif & Inspeksi Fasilitas (Triwulanan)',
          unit: 'siklus',
          volume: 4,
          sourceType: 'ahsp',
          sourceId: 'ahsp-mnt-overhaul',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
    {
      id: 'tpl-o2',
      code: 'OM-2',
      name: 'Kepatuhan K3 & Penggantian Komponen Pendukung',
      items: [
        {
          id: 'tpl-oi2',
          code: 'O2.1',
          description: 'Perlengkapan K3, APD & Safety Signage Pemeliharaan',
          unit: 'paket',
          volume: 1,
          sourceType: 'unit_price',
          sourceId: 'up-pbj-k3',
          overheadPercent: 5,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
  ],
  agriculture: [
    {
      id: 'tpl-ag1',
      code: 'DIV-I',
      name: 'Pengolahan Lahan, Pemupukan Dasar & Bedengan',
      items: [
        {
          id: 'tpl-agi1',
          code: '1.1',
          description: 'Pengolahan Lahan Mekanis, Pemupukan Dasar & Pembentukan Bedengan',
          unit: 'Ha',
          volume: 10,
          sourceType: 'ahsp',
          sourceId: 'ahsp-agr-olah',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
    {
      id: 'tpl-ag2',
      code: 'DIV-II',
      name: 'Instalasi Irigasi Tetes & Penanaman Bibit Unggul',
      items: [
        {
          id: 'tpl-agi2',
          code: '2.1',
          description: 'Penanaman Bibit Unggul, Mulsa & Jaringan Irigasi Tetes Presisi',
          unit: 'Ha',
          volume: 10,
          sourceType: 'ahsp',
          sourceId: 'ahsp-agr-tanam',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
  ],
  export_import: [
    {
      id: 'tpl-ex1',
      code: 'DIV-I',
      name: 'Pengemasan Ekspor, Trucking & Kepabeanan (PPJK)',
      items: [
        {
          id: 'tpl-exi1',
          code: '1.1',
          description: 'Jasa Pengurusan Dokumen Kepabeanan (PEB/PIB) & Karantina',
          unit: 'dokumen',
          volume: 6,
          sourceType: 'unit_price',
          sourceId: 'up-exim-ppjk',
          overheadPercent: 5,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
    {
      id: 'tpl-ex2',
      code: 'DIV-II',
      name: 'Pengiriman Kontainer FCL, Freight & Asuransi Kargo',
      items: [
        {
          id: 'tpl-exi2',
          code: '2.1',
          description: 'Paket Pengiriman Kontainer FCL 40ft Door-to-Port Lengkap',
          unit: 'kontainer',
          volume: 6,
          sourceType: 'ahsp',
          sourceId: 'ahsp-exim-shipment',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
  ],
  livestock: [
    {
      id: 'tpl-pt1',
      code: 'DIV-I',
      name: 'Pembangunan Kandang Biosekuriti, Gudang Pakan & Sanitasi',
      items: [
        {
          id: 'tpl-pti1',
          code: '1.1',
          description: 'Pembangunan & Perlengkapan Kandang Biosekuriti Terpadu',
          unit: 'm2',
          volume: 600,
          sourceType: 'ahsp',
          sourceId: 'ahsp-ptn-kandang',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
    {
      id: 'tpl-pt2',
      code: 'DIV-II',
      name: 'Pengadaan Bibit Ternak, Pakan Konsentrat & Vaksinasi',
      items: [
        {
          id: 'tpl-pti2',
          code: '2.1',
          description: 'Paket Pengadaan & Pemeliharaan Ternak (Bibit, Pakan & Vaksin)',
          unit: 'ekor',
          volume: 50,
          sourceType: 'ahsp',
          sourceId: 'ahsp-ptn-pemeliharaan',
          overheadPercent: 0,
          actualCost: 0,
          physicalProgress: 0,
        },
      ],
    },
  ],
};

const SECTOR_DEFAULTS: Record<ProjectSector, { prefix: string; ikw: number }> = {
  construction: { prefix: 'KNS', ikw: 1.05 },
  infrastructure: { prefix: 'INF', ikw: 1.08 },
  mining: { prefix: 'MIN', ikw: 1.15 },
  epc_energy: { prefix: 'EPC', ikw: 1.1 },
  procurement: { prefix: 'PBJ', ikw: 1.0 },
  it_digital: { prefix: 'ITD', ikw: 1.0 },
  maintenance: { prefix: 'MNT', ikw: 1.02 },
  agriculture: { prefix: 'AGR', ikw: 1.02 },
  export_import: { prefix: 'EXM', ikw: 1.0 },
  livestock: { prefix: 'PTN', ikw: 1.03 },
};

export function NewProjectModal({ onClose, onCreateProject }: NewProjectModalProps) {
  const { t, language } = useLanguage();
  const np = t.modals.newProject;
  const sectorEntries = Object.entries(t.domain.sectors) as Array<
    [ProjectSector, { label: string; shortLabel: string; scopeHint: string }]
  >;

  const [sector, setSector] = useState<ProjectSector>('construction');
  const [subType, setSubType] = useState('');
  const [code, setCode] = useState('PRJ-KNS-2026-11');
  const [name, setName] = useState('');
  const [client, setClient] = useState('');
  const [location, setLocation] = useState(() => np.defaultLocations.construction);
  const [projectPicName, setProjectPicName] = useState('');
  const [fieldPicName, setFieldPicName] = useState('');
  const [officePhone, setOfficePhone] = useState('');
  const [mobilePhone, setMobilePhone] = useState('');
  const [officeAddress, setOfficeAddress] = useState('');
  const [regionalIndex, setRegionalIndex] = useState(1.05);
  const [taxPercent, setTaxPercent] = useState(11);
  const [useTemplate, setUseTemplate] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSectorPick = (next: ProjectSector) => {
    setSector(next);
    const cfg = SECTOR_DEFAULTS[next];
    setCode(`PRJ-${cfg.prefix}-2026-${Math.floor(10 + Math.random() * 89)}`);
    setRegionalIndex(cfg.ikw);
    setLocation(np.defaultLocations[next]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const tplText = np.sectorTemplates[sector];
      const divisions: WbsDivision[] = useTemplate
        ? SECTOR_TEMPLATES[sector].map((d, dIdx) => ({
            ...d,
            id: `div-${Date.now()}-${dIdx}`,
            code: tplText?.[dIdx]?.code || d.code,
            name: tplText?.[dIdx]?.name || d.name,
            items: d.items.map((it, iIdx) => ({
              ...it,
              id: `item-${Date.now()}-${dIdx}-${iIdx}`,
              description: tplText?.[dIdx]?.items?.[iIdx] || it.description,
            })),
          }))
        : [];

      const validated = validateProjectInput(
        {
          code,
          name,
          sector,
          subType: subType || undefined,
          client: client || t.validation.defaultClient,
          location: location || t.validation.defaultLocation,
          projectPicName: projectPicName || undefined,
          fieldPicName: fieldPicName || undefined,
          officePhone: officePhone || undefined,
          mobilePhone: mobilePhone || undefined,
          officeAddress: officeAddress || undefined,
          regionalIndex,
          taxPercent,
          defaultOverheadPercent: 10,
          status: 'Perencanaan',
          startDate: '2026-11-01',
          endDate: '2027-04-30',
          divisions,
          sCurve: [
            { id: 'sc-1', periodLabel: np.monthLabel(1), plannedPercent: 10, earnedPercent: 0, actualCost: 0 },
            { id: 'sc-2', periodLabel: np.monthLabel(2), plannedPercent: 25, earnedPercent: 0, actualCost: 0 },
            { id: 'sc-3', periodLabel: np.monthLabel(3), plannedPercent: 48, earnedPercent: 0, actualCost: 0 },
            { id: 'sc-4', periodLabel: np.monthLabel(4), plannedPercent: 72, earnedPercent: 0, actualCost: 0 },
            { id: 'sc-5', periodLabel: np.monthLabel(5), plannedPercent: 90, earnedPercent: 0, actualCost: 0 },
            { id: 'sc-6', periodLabel: np.monthLabel(6), plannedPercent: 100, earnedPercent: 0, actualCost: 0 },
          ],
        },
        language,
      );

      await onCreateProject(validated);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : np.errCreate);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{np.title}</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{np.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto scroll-thin p-5 text-xs">
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <div>
            <span className="mb-2 block text-xs font-medium text-slate-700">
              {np.sectorSectionLabel(sectorEntries.length)}
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {sectorEntries.map(([sectorId, opt]) => {
                const selected = sector === sectorId;
                return (
                  <button
                    key={sectorId}
                    type="button"
                    onClick={() => handleSectorPick(sectorId)}
                    className={`min-w-0 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'border-blue-700 bg-blue-50/70 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-slate-900" title={opt.label}>
                        {opt.label}
                      </span>
                      {selected && (
                        <span className="shrink-0 text-[11px] font-medium text-blue-700 whitespace-nowrap">
                          {np.selectedBadge}
                        </span>
                      )}
                    </div>
                    <div
                      className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500"
                      title={opt.scopeHint}
                    >
                      {opt.scopeHint}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{np.codeLabel}</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{np.nameLabel}</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={np.namePlaceholder}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{np.subTypeLabel}</label>
              <input
                type="text"
                value={subType}
                onChange={(e) => setSubType(e.target.value)}
                placeholder={np.subTypePlaceholder}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{np.clientLabel}</label>
              <input
                type="text"
                value={client}
                onChange={(e) => setClient(e.target.value)}
                placeholder={np.clientPlaceholder}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{np.locationLabel}</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="font-semibold text-slate-800">{np.picBoxTitle}</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{np.picProjLabel}</label>
                <input
                  type="text"
                  value={projectPicName}
                  onChange={(e) => setProjectPicName(e.target.value)}
                  placeholder={np.picProjPlaceholder}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{np.picFieldLabel}</label>
                <input
                  type="text"
                  value={fieldPicName}
                  onChange={(e) => setFieldPicName(e.target.value)}
                  placeholder={np.picFieldPlaceholder}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{np.officePhoneLabel}</label>
                <input
                  type="tel"
                  value={officePhone}
                  onChange={(e) => setOfficePhone(e.target.value)}
                  placeholder={np.officePhonePlaceholder}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono focus:border-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">{np.mobilePhoneLabel}</label>
                <input
                  type="tel"
                  value={mobilePhone}
                  onChange={(e) => setMobilePhone(e.target.value)}
                  placeholder={np.mobilePhonePlaceholder}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{np.officeAddressLabel}</label>
              <input
                type="text"
                value={officeAddress}
                onChange={(e) => setOfficeAddress(e.target.value)}
                placeholder={np.officeAddressPlaceholder}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{np.ikwLabel}</label>
              <input
                type="number"
                min={0.5}
                max={2.5}
                step={0.01}
                value={regionalIndex}
                onChange={(e) => setRegionalIndex(Number(e.target.value) || 1)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-right font-mono tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{np.taxLabel}</label>
              <input
                type="number"
                min={0}
                max={25}
                step={0.5}
                value={taxPercent}
                onChange={(e) => setTaxPercent(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-right font-mono tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-700">
            <input
              type="checkbox"
              checked={useTemplate}
              onChange={(e) => setUseTemplate(e.target.checked)}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span>{np.useTemplateCheckbox}</span>
          </label>

          <div className="flex justify-end gap-2.5 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-blue-700 px-4 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {submitting ? np.submittingBtn : np.createBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
