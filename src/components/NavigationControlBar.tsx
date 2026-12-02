import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { memo } from 'react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useOptionalNavigation } from '../context/NavigationContext.tsx';

interface NavigationControlBarProps {
  /** Compact mode hides text labels on Back/Forward buttons for tight headers like TopBar */
  compact?: boolean;
  /** Optional override for the Back handler (e.g. closing a detail panel smoothly) */
  onBackOverride?: () => void;
  /** Optional custom Back label when onBackOverride is provided */
  backLabelOverride?: string;
  /** Optional extra reload callback invoked right after pulling fresh Supabase state */
  onExtraRefresh?: () => Promise<void> | void;
  /** Optional external loading state combined with global refresh spinner */
  externalRefreshing?: boolean;
  className?: string;
}

export const NavigationControlBar = memo(function NavigationControlBar({
  compact = false,
  onBackOverride,
  backLabelOverride,
  onExtraRefresh,
  externalRefreshing = false,
  className = '',
}: NavigationControlBarProps) {
  const { t } = useLanguage();
  const nav = useOptionalNavigation();

  if (!nav) return null;

  const canGoBack = Boolean(onBackOverride) || nav.canGoBack;
  const canGoForward = nav.canGoForward;
  const refreshing = nav.isRefreshing || externalRefreshing;

  const handleBack = () => {
    if (onBackOverride) {
      onBackOverride();
      return;
    }
    nav.goBack();
  };

  return (
    <div
      role="group"
      aria-label={t.nav.controls.breadcrumbAria}
      className={`inline-flex items-center rounded-lg border border-slate-200 bg-white shadow-2xs shrink-0 ${className}`}
    >
      <button
        type="button"
        onClick={handleBack}
        disabled={!canGoBack}
        title={t.nav.controls.backTitle}
        aria-label={backLabelOverride || t.nav.controls.back}
        className={`inline-flex items-center gap-1 rounded-l-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
          canGoBack
            ? 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
            : 'cursor-not-allowed text-slate-300'
        }`}
      >
        <ChevronLeft className="h-3.5 w-3.5 shrink-0" />
        {!compact && <span>{backLabelOverride || t.nav.controls.back}</span>}
      </button>

      <div className="h-4 w-px bg-slate-200" aria-hidden="true" />

      <button
        type="button"
        onClick={nav.goForward}
        disabled={!canGoForward}
        title={t.nav.controls.forwardTitle}
        aria-label={t.nav.controls.forward}
        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
          canGoForward
            ? 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
            : 'cursor-not-allowed text-slate-300'
        }`}
      >
        {!compact && <span>{t.nav.controls.forward}</span>}
        <ChevronRight className="h-3.5 w-3.5 shrink-0" />
      </button>

      <div className="h-4 w-px bg-slate-200" aria-hidden="true" />

      <button
        type="button"
        onClick={() => void nav.refreshFromSupabase(onExtraRefresh)}
        disabled={refreshing}
        title={t.nav.controls.refreshTitle}
        aria-label={t.nav.controls.refresh}
        className="inline-flex items-center gap-1.5 rounded-r-lg px-2.5 py-1.5 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-50 hover:text-blue-800 disabled:opacity-60 whitespace-nowrap"
      >
        <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${refreshing ? 'animate-spin' : ''}`} />
        {!compact && (
          <span>{refreshing ? t.nav.controls.refreshing : t.nav.controls.refresh}</span>
        )}
      </button>
    </div>
  );
});
