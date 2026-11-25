import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useUiDensity } from '../context/UiDensityContext';

export interface CollapsibleSectionProps {
  id?: string;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  summaryText?: string;
  defaultOpen?: boolean;
  collapseInCompact?: boolean;
  expandSignal?: number;
  headerExtra?: React.ReactNode;
  className?: string;
  headerClassName?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  id,
  title,
  subtitle,
  icon,
  summaryText,
  defaultOpen = true,
  collapseInCompact = true,
  expandSignal = 0,
  headerExtra,
  className = '',
  headerClassName = '',
  bodyClassName = '',
  children,
}) => {
  const { t } = useLanguage();
  const { compactMode, compactRevision } = useUiDensity();

  const [isOpen, setIsOpen] = useState<boolean>(() =>
    compactMode && collapseInCompact ? false : defaultOpen
  );

  useEffect(() => {
    if (compactRevision > 0) {
      setIsOpen(compactMode && collapseInCompact ? false : defaultOpen);
    }
  }, [compactRevision, compactMode, collapseInCompact, defaultOpen]);

  useEffect(() => {
    if (expandSignal > 0) {
      setIsOpen(true);
    }
  }, [expandSignal]);

  return (
    <section
      id={id}
      className={`rounded-lg border border-slate-200 bg-white overflow-hidden transition-colors ${className}`}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${
          isOpen ? 'border-b border-slate-200' : ''
        } ${headerClassName}`}
      >
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-expanded={isOpen}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left group focus:outline-none"
        >
          {icon && (
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-700 group-hover:bg-slate-200/70 transition-colors">
              {icon}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
              <h3 title={title} className="max-w-full text-sm font-semibold text-slate-900 truncate">
                {title}
              </h3>
              {summaryText && (
                <span
                  title={summaryText}
                  className="max-w-full text-xs font-medium text-slate-500 tabular-nums truncate"
                >
                  · {summaryText}
                </span>
              )}
            </div>
            {subtitle && isOpen && (
              <p
                title={subtitle}
                className="mt-0.5 text-xs leading-relaxed text-slate-500 truncate"
              >
                {subtitle}
              </p>
            )}
          </div>
        </button>

        <div className="flex max-w-full flex-wrap items-center gap-2 shrink-0">
          {isOpen && headerExtra}
          <button
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            aria-expanded={isOpen}
            title={
              isOpen ? t.common.minimizeSectionTitle(title) : t.common.expandSectionTitle(title)
            }
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            {isOpen ? (
              <>
                <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
                <span>{t.common.minimize}</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                <span>{t.common.expand}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {isOpen && <div className={bodyClassName}>{children}</div>}
    </section>
  );
};
