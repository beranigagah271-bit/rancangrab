import { Fragment } from 'react';
import { FileSpreadsheet, Printer, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { AuthUser } from '../types/rab.ts';
import { exportExcelWorkbook, generateCorporateDocRef } from '../utils/accounting.ts';
import {
  type ComputedProjectSummary,
  formatBytes,
  formatIDR,
  formatNumber,
} from '../utils/calculations.ts';
import { getLatestRevisionCode } from '../utils/rabVersioning.ts';
import { CorporateLetterhead, CorporateSignatureBlock } from './CorporateReportHeader.tsx';

interface PrintReportViewProps {
  summary: ComputedProjectSummary;
  companyName?: string;
  currentUser?: AuthUser;
  onClose: () => void;
}

export function PrintReportView({
  summary,
  companyName = 'PT RancangRAB Konstruksi Enterprise',
  currentUser,
  onClose,
}: PrintReportViewProps) {
  const { project } = summary;
  const { t, language, intlLocale } = useLanguage();
  const pr = t.dashboard.printReport;
  const cr = t.corporateReport;

  const latestRevisionCode = getLatestRevisionCode(project);
  const docRef = generateCorporateDocRef('RAB', project.code, latestRevisionCode);
  const printedAt = new Date().toLocaleString(intlLocale);

  const verificationStatus: 'approved' | 'pending' | 'revision' =
    project.estimatorApproval?.status === 'approved'
      ? 'approved'
      : project.estimatorApproval?.status === 'revision_requested'
        ? 'revision'
        : 'pending';

  const latestRevision =
    project.revisions && project.revisions.length > 0
      ? project.revisions[project.revisions.length - 1]
      : undefined;

  const makerName =
    latestRevision?.createdByName ||
    project.projectPicName ||
    currentUser?.fullName ||
    'Tim Estimator / Engineering';
  const makerUsername = latestRevision?.createdByUsername || currentUser?.username;
  const makerRole =
    latestRevision?.createdByRole ||
    (currentUser ? t.domain.userRoles[currentUser.role] || currentUser.role : 'Engineering / Maker');
  const makerTimestamp = latestRevision?.createdAt
    ? new Date(latestRevision.createdAt).toLocaleString(intlLocale)
    : undefined;

  const checkerName = project.estimatorApproval?.approvedByName;
  const checkerUsername = project.estimatorApproval?.approvedByUsername;
  const checkerRole = project.estimatorApproval?.approvedByRole
    ? t.domain.userRoles[project.estimatorApproval.approvedByRole] ||
      project.estimatorApproval.approvedByRole
    : undefined;
  const checkerTimestamp = project.estimatorApproval?.approvedAt
    ? new Date(project.estimatorApproval.approvedAt).toLocaleString(intlLocale)
    : undefined;

  const handleExportOfficialExcel = () => {
    const today = new Date().toISOString().slice(0, 10);
    const headers = [
      pr.colCode,
      pr.colDescription,
      pr.colUnit,
      pr.colVolume,
      pr.colUnitPrice,
      pr.colTotalPrice,
    ];
    const rows: (string | number)[][] = [];
    for (const div of summary.divisions) {
      rows.push([
        div.division.code,
        div.division.name.toUpperCase(),
        '',
        '',
        '',
        Math.round(div.totalBudget),
      ]);
      for (const ci of div.items) {
        rows.push([
          ci.item.code,
          `${ci.item.description} (${ci.sourceLabel})`,
          ci.item.unit,
          ci.item.volume,
          Math.round(ci.resolvedUnitPrice),
          Math.round(ci.totalBudget),
        ]);
      }
    }
    rows.push(['', '', '', '', pr.subtotalLabel, Math.round(summary.subtotalBudget)]);
    rows.push(['', '', '', '', pr.vatLabel(project.taxPercent), Math.round(summary.taxAmount)]);
    rows.push(['', '', '', '', pr.grandTotalLabel, Math.round(summary.grandTotalBudget)]);

    exportExcelWorkbook(
      [{ sheetName: cr.rabSheetName, headers, rows }],
      `RAB_Resmi_${project.code}_${latestRevisionCode}_${today}.xlsx`,
      {
        companyName,
        reportTitle: `${cr.rabDocTitle} — ${project.name}`,
        documentRef: docRef,
        periodOrScope: `${project.code} · ${project.client} · ${project.location} (${latestRevisionCode})`,
        printedAt,
        makerLabel: `${makerName}${makerUsername ? ` (@${makerUsername})` : ''} · ${makerRole}`,
        checkerLabel: checkerName
          ? `${checkerName}${checkerUsername ? ` (@${checkerUsername})` : ''} · ${checkerRole || 'Checker'}`
          : '-',
        approvalStatusLabel:
          verificationStatus === 'approved'
            ? cr.verificationBadgeApproved
            : verificationStatus === 'revision'
              ? cr.verificationBadgeRevision
              : cr.verificationBadgePending,
        approvalNote: project.estimatorApproval?.note,
        labels: {
          docRef: cr.docRefLabel,
          scope: cr.scopePeriodLabel,
          printedAt: cr.printedAtLabel,
          makerCheckerHeader: cr.makerCheckerSectionTitle,
          makerBy: cr.makerBoxTitle,
          checkerBy: cr.checkerBoxTitle,
          auditNote: cr.auditNotePrefix,
          signatureLine: cr.digitalParafPlaceholder,
        },
      },
    );
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/60 p-4 sm:p-8">
      <div className="mx-auto max-w-4xl rounded-lg border border-slate-200 bg-white shadow-2xl print:max-w-none print:border-0 print:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4 sm:px-6 no-print">
          <div>
            <span className="text-sm font-semibold text-slate-900">{pr.toolbarTitle}</span>
            <div className="font-mono text-[11px] text-slate-500">
              {docRef} · {latestRevisionCode}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportOfficialExcel}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {cr.exportOfficialExcelBtn}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              {cr.exportOfficialPdfBtn}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.common.close}
              className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-8 text-xs text-slate-900 space-y-6">
          <CorporateLetterhead
            companyName={companyName}
            docTitle={cr.rabDocTitle}
            documentRef={docRef}
            scopeOrPeriod={`${project.client} · ${project.location}`}
            revisionOrRef={`${latestRevisionCode} (${project.startDate} – ${project.endDate})`}
            printedAt={printedAt}
            verificationStatus={verificationStatus}
          />

          <div className="border-b border-slate-200 pb-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {pr.docEyebrow}
            </div>
            <h1 className="mt-1 text-lg font-bold text-slate-900">{project.name}</h1>
            <div className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1.5 text-xs text-slate-600 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                {pr.codeLabel}{' '}
                <span className="font-mono font-semibold text-slate-900">{project.code}</span>
              </div>
              <div>
                {pr.sectorLabel}{' '}
                <span className="font-medium text-slate-900">
                  {t.domain.sectors[project.sector].label}
                </span>
              </div>
              <div>
                {pr.locationLabel}{' '}
                <span className="font-medium text-slate-900">{project.location}</span>
              </div>
              <div>
                {pr.ikwLabel}{' '}
                <span className="font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                  {project.regionalIndex.toFixed(2)}x
                </span>
              </div>
            </div>
            {(project.projectPicName ||
              project.fieldPicName ||
              project.officePhone ||
              project.mobilePhone ||
              project.officeAddress) && (
              <div className="mt-2 grid grid-cols-1 gap-x-8 gap-y-1 border-t border-slate-200 pt-2 text-[11px] text-slate-600 sm:grid-cols-3">
                <div>
                  {pr.picProjectLabel}{' '}
                  <span className="font-semibold text-slate-900">
                    {project.projectPicName || '-'}
                  </span>
                </div>
                <div>
                  {pr.picFieldLabel}{' '}
                  <span className="font-semibold text-slate-900">
                    {project.fieldPicName || '-'}
                  </span>
                </div>
                <div>
                  {pr.officePhoneMobileLabel}{' '}
                  <span className="font-mono font-medium text-slate-900">
                    {project.officePhone || '-'} / {project.mobilePhone || '-'}
                  </span>
                </div>
                {project.officeAddress && (
                  <div className="sm:col-span-3">
                    {pr.officeAddressLabel}{' '}
                    <span className="font-medium text-slate-900">{project.officeAddress}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="overflow-x-auto scroll-thin print:overflow-visible">
            <table className="w-full min-w-[680px] border-collapse text-xs">
              <thead>
                <tr className="border-y border-slate-300 bg-slate-100 text-[11px] font-semibold text-slate-700">
                  <th className="min-w-[72px] px-2.5 py-2 text-left">{pr.colCode}</th>
                  <th className="min-w-[220px] px-2.5 py-2 text-left">{pr.colDescription}</th>
                  <th className="min-w-[64px] px-2.5 py-2 text-center">{pr.colUnit}</th>
                  <th className="min-w-[84px] px-2.5 py-2 text-right">{pr.colVolume}</th>
                  <th className="min-w-[115px] px-2.5 py-2 text-right">{pr.colUnitPrice}</th>
                  <th className="min-w-[125px] px-2.5 py-2 text-right">{pr.colTotalPrice}</th>
                </tr>
              </thead>
            <tbody>
              {summary.divisions.map((div) => (
                <Fragment key={div.division.id}>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold">
                    <td className="py-2 px-2 font-mono">{div.division.code}</td>
                    <td className="py-2 px-2" colSpan={4}>
                      <div>{div.division.name}</div>
                      {(div.division.projectPicName ||
                        div.division.fieldPicName ||
                        div.division.officePhone ||
                        div.division.mobilePhone) && (
                        <div className="mt-0.5 text-[10px] font-normal text-slate-600">
                          {pr.picProjectLabel} {div.division.projectPicName || '-'} ·{' '}
                          {pr.picFieldLabel} {div.division.fieldPicName || '-'} ·{' '}
                          {pr.officePhoneMobileLabel} {div.division.officePhone || '-'} /{' '}
                          {div.division.mobilePhone || '-'}
                          {div.division.officeAddress
                            ? ` · ${pr.divAddressPrefix} ${div.division.officeAddress}`
                            : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatIDR(div.totalBudget, language)}
                    </td>
                  </tr>
                  {div.items.map((ci) => (
                    <tr key={ci.item.id} className="border-b border-slate-100">
                      <td className="py-1.5 px-2 font-mono text-slate-600 whitespace-nowrap">
                        {ci.item.code}
                      </td>
                      <td className="py-1.5 px-2">
                        <div>{ci.item.description}</div>
                        <div className="text-[10px] text-slate-500 font-mono">{ci.sourceLabel}</div>
                      </td>
                      <td className="py-1.5 px-2 text-center font-mono whitespace-nowrap">
                        {ci.item.unit}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatNumber(ci.item.volume, 2, language)}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatIDR(ci.resolvedUnitPrice, language)}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatIDR(ci.totalBudget, language)}
                      </td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
          </div>

          <div className="ml-auto max-w-sm space-y-1.5 border-t border-slate-300 pt-3 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-600">{pr.subtotalLabel}</span>
              <span className="font-mono font-medium tabular-nums whitespace-nowrap">
                {formatIDR(summary.subtotalBudget, language)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">{pr.vatLabel(project.taxPercent)}</span>
              <span className="font-mono font-medium tabular-nums whitespace-nowrap">
                {formatIDR(summary.taxAmount, language)}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-900 pt-2 text-sm font-bold">
              <span>{pr.grandTotalLabel}</span>
              <span className="font-mono tabular-nums whitespace-nowrap">
                {formatIDR(summary.grandTotalBudget, language)}
              </span>
            </div>
          </div>

          {project.estimatorApproval?.status === 'approved' && (
            <div className="mt-6 rounded-lg border border-emerald-300 bg-emerald-50/40 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 pb-2">
                <span className="font-bold uppercase tracking-wider text-emerald-900">
                  {pr.approvalSheetTitle}
                </span>
                <span className="font-mono font-semibold text-emerald-800">
                  {pr.verifiedApprovedBadge}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <div className="text-[11px] text-slate-500">{pr.approvingEstimatorLabel}</div>
                  <div className="mt-0.5 font-semibold text-slate-900">
                    {project.estimatorApproval.approvedByName || '-'}
                  </div>
                  <div className="font-mono text-[11px] text-slate-600">
                    @{project.estimatorApproval.approvedByUsername || '-'} ·{' '}
                    {project.estimatorApproval.approvedByRole
                      ? t.domain.userRoles[project.estimatorApproval.approvedByRole] ||
                        project.estimatorApproval.approvedByRole
                      : '-'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{pr.approvalTimeLabel}</div>
                  <div className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                    {project.estimatorApproval.approvedAt
                      ? new Date(project.estimatorApproval.approvedAt).toLocaleString(intlLocale)
                      : '-'}
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                    {pr.divAndItemSummary(
                      project.estimatorApproval.divisionCount ?? summary.divisions.length,
                      project.estimatorApproval.itemCount ??
                        summary.divisions.reduce((acc, d) => acc + d.items.length, 0),
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{pr.approvedContractTotalLabel}</div>
                  <div className="mt-0.5 font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                    {formatIDR(
                      project.estimatorApproval.compiledTotal ?? summary.grandTotalBudget,
                      language,
                    )}
                  </div>
                </div>
              </div>
              {project.estimatorApproval.note && (
                <div className="mt-3 border-t border-emerald-200/80 pt-2 text-[11px] text-slate-700">
                  <span className="font-semibold">{pr.estimatorNoteLabel}</span>{' '}
                  {project.estimatorApproval.note}
                </div>
              )}
            </div>
          )}

          {project.estimatorApproval?.status === 'revision_requested' && (
            <div className="mt-6 rounded-lg border border-amber-300 bg-amber-50/50 p-4 text-xs">
              <div className="font-bold uppercase tracking-wider text-amber-900">
                {pr.revisionRequiredBanner(project.estimatorApproval.approvedByUsername || '-')}
              </div>
              {project.estimatorApproval.note && (
                <p className="mt-1 text-slate-700">{project.estimatorApproval.note}</p>
              )}
            </div>
          )}

          {project.documents && project.documents.length > 0 && (
            <div className="mt-6 rounded-lg border border-slate-300 p-4 text-xs">
              <div className="mb-2 font-bold uppercase tracking-wider text-slate-800">
                {pr.attachmentsTitle(project.documents.length)}
              </div>
              <div className="overflow-x-auto scroll-thin print:overflow-visible">
                <table className="w-full min-w-[660px] border-collapse text-[11px]">
                  <thead>
                    <tr className="border-y border-slate-200 bg-slate-50 text-left font-semibold text-slate-700">
                      <th className="min-w-[210px] px-2.5 py-2">{pr.colDocName}</th>
                      <th className="min-w-[140px] px-2.5 py-2">{pr.colDocCategory}</th>
                      <th className="min-w-[70px] px-2.5 py-2">{pr.colDocVersion}</th>
                      <th className="min-w-[110px] px-2.5 py-2">SHA-256</th>
                      <th className="min-w-[130px] px-2.5 py-2">{pr.colDocControlStatus}</th>
                    </tr>
                  </thead>
                <tbody className="divide-y divide-slate-100">
                  {project.documents.map((doc) => (
                    <tr key={doc.id}>
                      <td className="px-2 py-1.5">
                        <span className="font-medium text-slate-900">{doc.title}</span>{' '}
                        <span className="font-mono text-slate-500 tabular-nums">
                          ({doc.fileName} · {formatBytes(doc.sizeBytes)})
                        </span>
                        {(doc.identityHolderName || doc.identityHolderRole) && (
                          <div className="mt-0.5 text-[10px] text-slate-700">
                            {pr.identityPrefix}{' '}
                            <span className="font-semibold">{doc.identityHolderName || '-'}</span>
                            {doc.identityHolderRole ? ` (${doc.identityHolderRole})` : ''}
                          </div>
                        )}
                        {(doc.creditTime || doc.creditLocation || doc.creditAmount !== undefined) && (
                          <div className="mt-0.5 font-mono text-[10px] text-slate-600 tabular-nums">
                            {doc.creditTime && (
                              <span>
                                {pr.creditTimePrefix}{' '}
                                {Number.isNaN(new Date(doc.creditTime).getTime())
                                  ? doc.creditTime
                                  : new Date(doc.creditTime).toLocaleString(intlLocale)}
                              </span>
                            )}
                            {doc.creditTime && doc.creditLocation && ' · '}
                            {doc.creditLocation && (
                              <span>
                                {pr.creditLocPrefix} {doc.creditLocation}
                              </span>
                            )}
                            {typeof doc.creditAmount === 'number' && doc.creditAmount > 0 && (
                              <span className="whitespace-nowrap">
                                {(doc.creditTime || doc.creditLocation) && ' · '}
                                {pr.creditAmountPrefix} {formatIDR(doc.creditAmount, language)}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-slate-700">
                        <div>{t.domain.docCategories[doc.category]}</div>
                        {doc.divisionCode && (
                          <div className="font-mono text-[10px] text-slate-500">
                            {doc.divisionCode} — {doc.divisionName}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-1.5 font-mono">{doc.version}</td>
                      <td className="px-2 py-1.5 font-mono text-slate-600">
                        {doc.sha256.slice(0, 14)}...
                      </td>
                      <td className="px-2 py-1.5 font-semibold">
                        {doc.securityStatus === 'locked'
                          ? pr.secLocked
                          : doc.securityStatus === 'verified_compiled'
                            ? pr.secVerified
                            : pr.secDraft}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}

          <CorporateSignatureBlock
            makerName={makerName}
            makerUsername={makerUsername}
            makerRole={makerRole}
            makerTimestamp={makerTimestamp}
            checkerName={checkerName}
            checkerUsername={checkerUsername}
            checkerRole={checkerRole}
            checkerTimestamp={checkerTimestamp}
            verificationNote={project.estimatorApproval?.note}
          />
        </div>
      </div>
    </div>
  );
}

