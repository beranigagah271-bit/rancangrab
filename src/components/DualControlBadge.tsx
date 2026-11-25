import { useLanguage } from '../context/LanguageContext.tsx';
import type { DualControlStatus } from '../types/rab.ts';

export function DualControlStatusBadge({ status }: { status?: DualControlStatus }) {
  const { t } = useLanguage();
  if (!status || status === 'approved') return null;
  if (status === 'pending_approval') {
    return (
      <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 whitespace-nowrap">
        {t.common.pendingApproval}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded border border-rose-300 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800 whitespace-nowrap">
      {t.common.rejected}
    </span>
  );
}
