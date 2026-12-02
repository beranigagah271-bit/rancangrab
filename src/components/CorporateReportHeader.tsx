import { Building2, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';

export interface CorporateLetterheadProps {
  companyName: string;
  docTitle: string;
  documentRef: string;
  scopeOrPeriod: string;
  revisionOrRef?: string;
  printedAt: string;
  verificationStatus?: 'approved' | 'pending' | 'revision';
  printOnly?: boolean;
}

export function CorporateLetterhead({
  companyName,
  docTitle,
  documentRef,
  scopeOrPeriod,
  revisionOrRef,
  printedAt,
  verificationStatus = 'approved',
  printOnly = false,
}: CorporateLetterheadProps) {
  const { t } = useLanguage();
  const cr = t.corporateReport;

  const verificationLabel =
    verificationStatus === 'approved'
      ? cr.verificationBadgeApproved
      : verificationStatus === 'revision'
        ? cr.verificationBadgeRevision
        : cr.verificationBadgePending;

  return (
    <div
      className={`${printOnly ? 'hidden print:block mb-5' : ''} border-b-2 border-slate-900 pb-4 text-slate-900`}
    >
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start print:flex-row print:items-start">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border-2 border-slate-900 bg-slate-900 text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-bold uppercase tracking-tight text-slate-950">
              {companyName || 'PT RancangRAB Konstruksi Enterprise'}
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-600">
              {cr.letterheadSubtitle}
            </div>
            <div className="mt-1.5 text-sm font-bold tracking-tight text-blue-900 uppercase">
              {docTitle}
            </div>
          </div>
        </div>

        <div className="shrink-0 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-left sm:text-right print:text-right">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {cr.docRefLabel}
          </div>
          <div className="font-mono text-xs font-bold text-slate-950 tabular-nums">
            {documentRef}
          </div>
          <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-800">
            <ShieldCheck className="h-3 w-3 shrink-0" />
            <span>{verificationLabel}</span>
          </div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 border-t border-slate-200 pt-2.5 text-[11px] text-slate-700 sm:grid-cols-3 print:grid-cols-3">
        <div>
          <span className="text-slate-500">{cr.scopePeriodLabel}: </span>
          <span className="font-semibold text-slate-900">{scopeOrPeriod}</span>
        </div>
        <div>
          <span className="text-slate-500">{cr.revisionLabel}: </span>
          <span className="font-mono font-semibold text-slate-900">{revisionOrRef || '-'}</span>
        </div>
        <div className="sm:text-right print:text-right">
          <span className="text-slate-500">{cr.printedAtLabel}: </span>
          <span className="font-mono font-medium text-slate-900 tabular-nums">{printedAt}</span>
        </div>
      </div>
    </div>
  );
}

export interface CorporateSignatureBlockProps {
  makerName: string;
  makerUsername?: string;
  makerRole: string;
  makerTimestamp?: string;
  checkerName?: string;
  checkerUsername?: string;
  checkerRole?: string;
  checkerTimestamp?: string;
  verificationNote?: string;
  printOnly?: boolean;
}

export function CorporateSignatureBlock({
  makerName,
  makerUsername,
  makerRole,
  makerTimestamp,
  checkerName,
  checkerUsername,
  checkerRole,
  checkerTimestamp,
  verificationNote,
  printOnly = false,
}: CorporateSignatureBlockProps) {
  const { t } = useLanguage();
  const cr = t.corporateReport;

  return (
    <div
      className={`${printOnly ? 'hidden print:block mt-6' : 'mt-6'} rounded-lg border border-slate-300 bg-slate-50/50 p-4 text-xs text-slate-900 break-inside-avoid`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-800">
          {cr.makerCheckerSectionTitle}
        </span>
        <span className="font-mono text-[10px] font-semibold text-slate-600">
          {cr.defaultCompanySubtitle}
        </span>
      </div>

      {verificationNote && (
        <div className="mt-2.5 rounded border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700">
          <span className="font-semibold text-slate-900">{cr.auditNotePrefix} </span>
          {verificationNote}
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3 print:grid-cols-3">
        {/* Maker */}
        <div className="flex flex-col justify-between rounded-md border border-slate-200 bg-white p-3">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {cr.makerBoxTitle}
            </div>
            <div className="mt-1.5 font-semibold text-slate-900">{makerName}</div>
            <div className="font-mono text-[11px] text-slate-600">
              {makerUsername ? `@${makerUsername} · ` : ''}
              {makerRole}
            </div>
            {makerTimestamp && (
              <div className="mt-0.5 font-mono text-[10px] text-slate-500 tabular-nums">
                {cr.timestampPrefix} {makerTimestamp}
              </div>
            )}
          </div>
          <div className="mt-10 border-t border-dashed border-slate-300 pt-1.5 text-[10px] text-slate-500">
            {cr.digitalParafPlaceholder}
          </div>
        </div>

        {/* Checker */}
        <div className="flex flex-col justify-between rounded-md border border-slate-200 bg-white p-3">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {cr.checkerBoxTitle}
            </div>
            <div className="mt-1.5 font-semibold text-slate-900">
              {checkerName || '____________________'}
            </div>
            <div className="font-mono text-[11px] text-slate-600">
              {checkerUsername ? `@${checkerUsername} · ` : ''}
              {checkerRole || 'Estimator / Checker'}
            </div>
            {checkerTimestamp && (
              <div className="mt-0.5 font-mono text-[10px] text-slate-500 tabular-nums">
                {cr.timestampPrefix} {checkerTimestamp}
              </div>
            )}
          </div>
          <div className="mt-10 border-t border-dashed border-slate-300 pt-1.5 text-[10px] text-slate-500">
            {cr.digitalParafPlaceholder}
          </div>
        </div>

        {/* Management / Director */}
        <div className="flex flex-col justify-between rounded-md border border-slate-200 bg-white p-3">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {cr.directorBoxTitle}
            </div>
            <div className="mt-1.5 font-semibold text-slate-900">{cr.directorRoleLabel}</div>
            <div className="font-mono text-[11px] text-slate-500">{cr.directorSignLabel}</div>
          </div>
          <div className="mt-10 border-t border-dashed border-slate-300 pt-1.5 text-[10px] text-slate-500">
            {cr.digitalParafPlaceholder}
          </div>
        </div>
      </div>
    </div>
  );
}
