import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ActiveView, RabProject, UserRole } from '../types/rab.ts';
import { getDefaultViewForRole, sanitizeViewForRole } from '../utils/rbac.ts';
import { useLanguage } from './LanguageContext.tsx';

export type LedgerTabKey = 'income' | 'expense' | 'periods';
export type CoaTabKey = 'coa' | 'equity' | 'journal';

export type NavDetailContext =
  | { kind: 'pipeline_deal'; id: string; label: string }
  | { kind: 'rab_item'; id: string; label: string }
  | { kind: 'ahsp_recipe'; id: string; label: string }
  | { kind: 'price_history'; id: string; label: string }
  | { kind: 'vendor'; id: string; label: string }
  | { kind: 'hr_employee'; id: string; label: string }
  | { kind: 'income_tx'; id: string; label: string }
  | { kind: 'expense_tx'; id: string; label: string }
  | { kind: 'journal_entry'; id: string; label: string }
  | { kind: 'audit_entry'; id: string; label: string };

export interface NavLocation {
  view: ActiveView;
  projectId?: string;
  ledgerTab?: LedgerTabKey;
  coaTab?: CoaTabKey;
  detail?: NavDetailContext | null;
}

export interface BreadcrumbSegment {
  id: string;
  label: string;
  isCurrent: boolean;
  onClick?: () => void;
}

interface NavHistoryState {
  stack: NavLocation[];
  index: number;
}

export interface NavigationContextValue {
  location: NavLocation;
  canGoBack: boolean;
  canGoForward: boolean;
  isRefreshing: boolean;
  lastRefreshedAt: string | null;
  refreshError: string | null;
  breadcrumbs: BreadcrumbSegment[];
  navigate: (
    next: Partial<NavLocation> & { view: ActiveView },
    options?: { replace?: boolean },
  ) => void;
  setProjectLocation: (projectId: string) => void;
  setLedgerTabLocation: (tab: LedgerTabKey, nextView?: ActiveView) => void;
  setCoaTabLocation: (tab: CoaTabKey) => void;
  openDetail: (detail: NavDetailContext, options?: { replace?: boolean }) => void;
  closeDetail: () => void;
  goBack: () => void;
  goForward: () => void;
  refreshFromSupabase: (extraReload?: () => Promise<void> | void) => Promise<void>;
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

function isSameDetail(
  a: NavDetailContext | null | undefined,
  b: NavDetailContext | null | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.kind === b.kind && a.id === b.id && a.label === b.label;
}

function isSameLocation(a: NavLocation, b: NavLocation): boolean {
  return (
    a.view === b.view &&
    (a.projectId || '') === (b.projectId || '') &&
    (a.ledgerTab || '') === (b.ledgerTab || '') &&
    (a.coaTab || '') === (b.coaTab || '') &&
    isSameDetail(a.detail, b.detail)
  );
}

function getRootHomeView(role: UserRole): ActiveView {
  if (role === 'Administrator') return 'fin_dashboard';
  if (role === 'HR') return 'hr_payroll';
  return getDefaultViewForRole(role);
}

interface NavigationProviderProps {
  userRole: UserRole;
  activeProject?: RabProject;
  activeProjectId: string;
  onSyncProjectId: (projectId: string) => void;
  onRefreshSupabase: () => Promise<void>;
  children: ReactNode;
}

export function NavigationProvider({
  userRole,
  activeProject,
  activeProjectId,
  onSyncProjectId,
  onRefreshSupabase,
  children,
}: NavigationProviderProps) {
  const { t, intlLocale } = useLanguage();

  const initialLocation = useMemo<NavLocation>(() => {
    const startView = getDefaultViewForRole(userRole);
    return {
      view: startView,
      projectId: activeProjectId || undefined,
      ledgerTab: 'income',
      coaTab: 'coa',
      detail: null,
    };
  }, [userRole]); // intentionally anchored on mount/role

  const [historyState, setHistoryState] = useState<NavHistoryState>(() => ({
    stack: [initialLocation],
    index: 0,
  }));
  const stackRef = useRef<NavLocation[]>(historyState.stack);
  const indexRef = useRef<number>(historyState.index);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const syncProjectIdRef = useRef(onSyncProjectId);
  useEffect(() => {
    syncProjectIdRef.current = onSyncProjectId;
  }, [onSyncProjectId]);

  const userRoleRef = useRef(userRole);
  useEffect(() => {
    userRoleRef.current = userRole;
  }, [userRole]);

  // Keep refs synchronized with React state
  useEffect(() => {
    stackRef.current = historyState.stack;
    indexRef.current = historyState.index;
  }, [historyState]);

  const currentLocation = historyState.stack[historyState.index] || initialLocation;

  // Enforce role guard if role changes or an invalid view is on stack
  useEffect(() => {
    const safeView = sanitizeViewForRole(userRole, currentLocation.view);
    if (safeView !== currentLocation.view) {
      const sanitized: NavLocation = {
        ...currentLocation,
        view: safeView,
        detail: null,
      };
      setHistoryState((prev) => {
        const nextStack = [...prev.stack];
        nextStack[prev.index] = sanitized;
        stackRef.current = nextStack;
        return { stack: nextStack, index: prev.index };
      });
    }
  }, [userRole, currentLocation]);

  // Sync browser History API safely so browser Back/Forward never exits SPA or logs out
  useEffect(() => {
    const safeUrl = `${window.location.pathname}${window.location.search}`;
    try {
      window.history.replaceState({ rancangRabNavGuard: true }, '', safeUrl);
      window.history.pushState({ rancangRabNavIndex: indexRef.current }, '', safeUrl);
    } catch {
      // Ignore History API restrictions in sandboxed environments
    }

    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as
        | { rancangRabNavGuard?: boolean; rancangRabNavIndex?: number }
        | null;

      if (state?.rancangRabNavGuard) {
        // Keep authenticated user inside the app when pressing Browser Back at root
        try {
          window.history.pushState({ rancangRabNavIndex: indexRef.current }, '', safeUrl);
        } catch {
          // Ignore History API error
        }
        return;
      }

      if (typeof state?.rancangRabNavIndex === 'number') {
        const targetIdx = state.rancangRabNavIndex;
        if (targetIdx >= 0 && targetIdx < stackRef.current.length) {
          if (targetIdx === indexRef.current) return;
          const targetLoc = stackRef.current[targetIdx];
          const guardedLoc: NavLocation = {
            ...targetLoc,
            view: sanitizeViewForRole(userRoleRef.current, targetLoc.view),
          };
          indexRef.current = targetIdx;
          setHistoryState({ stack: stackRef.current, index: targetIdx });
          if (guardedLoc.projectId) {
            syncProjectIdRef.current(guardedLoc.projectId);
          }
        }
        return;
      }

      // Unknown external state while logged in: re-anchor cleanly
      try {
        window.history.pushState({ rancangRabNavIndex: indexRef.current }, '', safeUrl);
      } catch {
        // Ignore History API error
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const commitLocation = useCallback(
    (nextLoc: NavLocation, replace = false) => {
      const prevStack = stackRef.current;
      const prevIdx = indexRef.current;
      const current = prevStack[prevIdx];

      const resolved: NavLocation = {
        view: sanitizeViewForRole(userRoleRef.current, nextLoc.view),
        projectId: nextLoc.projectId ?? current?.projectId ?? activeProjectId ?? undefined,
        ledgerTab: nextLoc.ledgerTab ?? current?.ledgerTab ?? 'income',
        coaTab: nextLoc.coaTab ?? current?.coaTab ?? 'coa',
        detail: nextLoc.detail !== undefined ? nextLoc.detail : null,
      };

      if (current && isSameLocation(current, resolved)) {
        return;
      }

      if (resolved.projectId && resolved.projectId !== activeProjectId) {
        syncProjectIdRef.current(resolved.projectId);
      }

      const safeUrl = `${window.location.pathname}${window.location.search}`;
      if (replace) {
        const nextStack = [...prevStack];
        nextStack[prevIdx] = resolved;
        stackRef.current = nextStack;
        setHistoryState({ stack: nextStack, index: prevIdx });
        try {
          window.history.replaceState({ rancangRabNavIndex: prevIdx }, '', safeUrl);
        } catch {
          // Ignore History API errors
        }
        return;
      }

      const truncated = prevStack.slice(0, prevIdx + 1);
      const nextStack = [...truncated, resolved];
      // Cap stack length at 60 entries to keep memory bounded
      const maxEntries = 60;
      const trimmedStack =
        nextStack.length > maxEntries ? nextStack.slice(nextStack.length - maxEntries) : nextStack;
      const nextIdx = trimmedStack.length - 1;

      stackRef.current = trimmedStack;
      indexRef.current = nextIdx;
      setHistoryState({ stack: trimmedStack, index: nextIdx });
      try {
        window.history.pushState({ rancangRabNavIndex: nextIdx }, '', safeUrl);
      } catch {
        // Ignore History API errors
      }
    },
    [activeProjectId],
  );

  const navigate = useCallback(
    (
      next: Partial<NavLocation> & { view: ActiveView },
      options?: { replace?: boolean },
    ) => {
      const current = stackRef.current[indexRef.current];
      const nextView = sanitizeViewForRole(userRoleRef.current, next.view);
      const defaultLedgerTab: LedgerTabKey =
        nextView === 'fin_income'
          ? 'income'
          : nextView === 'fin_expense'
            ? 'expense'
            : nextView === 'fin_periods'
              ? 'periods'
              : next.ledgerTab ?? current?.ledgerTab ?? 'income';
      const defaultCoaTab: CoaTabKey =
        nextView === 'fin_capital'
          ? 'equity'
          : next.coaTab ?? current?.coaTab ?? 'coa';

      commitLocation(
        {
          view: nextView,
          projectId: next.projectId ?? current?.projectId ?? activeProjectId ?? undefined,
          ledgerTab: defaultLedgerTab,
          coaTab: defaultCoaTab,
          detail: next.detail !== undefined ? next.detail : null,
        },
        options?.replace,
      );
    },
    [activeProjectId, commitLocation],
  );

  const setProjectLocation = useCallback(
    (projectId: string) => {
      syncProjectIdRef.current(projectId);
      const current = stackRef.current[indexRef.current];
      if (!current) return;
      commitLocation({
        ...current,
        projectId,
        detail: null,
      });
    },
    [commitLocation],
  );

  const setLedgerTabLocation = useCallback(
    (tab: LedgerTabKey, nextView?: ActiveView) => {
      const current = stackRef.current[indexRef.current];
      commitLocation({
        ...(current || { view: 'fin_ledger' }),
        view: nextView || (current?.view.startsWith('fin_') ? current.view : 'fin_ledger'),
        ledgerTab: tab,
        detail: null,
      });
    },
    [commitLocation],
  );

  const setCoaTabLocation = useCallback(
    (tab: CoaTabKey) => {
      const current = stackRef.current[indexRef.current];
      commitLocation({
        ...(current || { view: 'fin_coa_journal' }),
        view: 'fin_coa_journal',
        coaTab: tab,
        detail: null,
      });
    },
    [commitLocation],
  );

  const openDetail = useCallback(
    (detail: NavDetailContext, options?: { replace?: boolean }) => {
      const current = stackRef.current[indexRef.current];
      if (!current) return;
      commitLocation(
        {
          ...current,
          detail,
        },
        options?.replace,
      );
    },
    [commitLocation],
  );

  const closeDetail = useCallback(() => {
    const current = stackRef.current[indexRef.current];
    if (!current || !current.detail) return;

    // If previous history entry is the exact same view without detail, step back cleanly
    const prevIdx = indexRef.current - 1;
    if (prevIdx >= 0) {
      const prevLoc = stackRef.current[prevIdx];
      if (
        prevLoc &&
        prevLoc.view === current.view &&
        !prevLoc.detail &&
        (prevLoc.ledgerTab || '') === (current.ledgerTab || '') &&
        (prevLoc.coaTab || '') === (current.coaTab || '')
      ) {
        indexRef.current = prevIdx;
        setHistoryState({ stack: stackRef.current, index: prevIdx });
        try {
          window.history.back();
        } catch {
          // Ignore History API error
        }
        return;
      }
    }

    commitLocation({
      ...current,
      detail: null,
    });
  }, [commitLocation]);

  const goBack = useCallback(() => {
    const prevIdx = indexRef.current - 1;
    if (prevIdx < 0) return;
    const target = stackRef.current[prevIdx];
    if (!target) return;

    indexRef.current = prevIdx;
    setHistoryState({ stack: stackRef.current, index: prevIdx });
    if (target.projectId) {
      syncProjectIdRef.current(target.projectId);
    }
    try {
      window.history.back();
    } catch {
      // Ignore History API error
    }
  }, []);

  const goForward = useCallback(() => {
    const nextIdx = indexRef.current + 1;
    if (nextIdx >= stackRef.current.length) return;
    const target = stackRef.current[nextIdx];
    if (!target) return;

    indexRef.current = nextIdx;
    setHistoryState({ stack: stackRef.current, index: nextIdx });
    if (target.projectId) {
      syncProjectIdRef.current(target.projectId);
    }
    try {
      window.history.forward();
    } catch {
      // Ignore History API error
    }
  }, []);

  const refreshFromSupabase = useCallback(
    async (extraReload?: () => Promise<void> | void) => {
      if (isRefreshing) return;
      setIsRefreshing(true);
      setRefreshError(null);
      try {
        await onRefreshSupabase();
        if (extraReload) {
          await extraReload();
        }
        const nowStr = new Date().toLocaleTimeString(intlLocale, {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
        setLastRefreshedAt(nowStr);
      } catch (err) {
        setRefreshError(
          err instanceof Error ? err.message : t.nav.controls.refreshFailed,
        );
      } finally {
        setIsRefreshing(false);
      }
    },
    [intlLocale, isRefreshing, onRefreshSupabase, t.nav.controls.refreshFailed],
  );

  // Build interactive hierarchical breadcrumbs reflecting exact position
  const breadcrumbs = useMemo<BreadcrumbSegment[]>(() => {
    const c = t.nav.controls;
    const rootView = getRootHomeView(userRole);
    const rootLabel =
      userRole === 'Administrator'
        ? c.rootHomeAdmin
        : userRole === 'Estimator'
          ? c.rootHomeEstimator
          : userRole === 'HR'
            ? c.rootHomeHr
            : c.rootHomePm;

    const segments: BreadcrumbSegment[] = [
      {
        id: 'root',
        label: rootLabel,
        isCurrent: false,
        onClick: () => navigate({ view: rootView, detail: null }),
      },
    ];

    const v = currentLocation.view;
    const detail = currentLocation.detail;

    const addGroupIfNotRoot = (label: string, targetView: ActiveView) => {
      segments.push({
        id: `group-${targetView}`,
        label,
        isCurrent: false,
        onClick: () => navigate({ view: targetView, detail: null }),
      });
    };

    if (v !== rootView) {
      if (v === 'pipeline') {
        segments.push({
          id: 'view-pipeline',
          label: t.nav.sidebarItems.pipeline,
          isCurrent: false,
          onClick: () => navigate({ view: 'pipeline', detail: null }),
        });
      } else if (v === 'fin_vendors') {
        segments.push({
          id: 'view-vendors',
          label: t.nav.groups.vendors,
          isCurrent: false,
          onClick: () => navigate({ view: 'fin_vendors', detail: null }),
        });
      } else if (v === 'hr_payroll') {
        segments.push({
          id: 'view-hr-payroll',
          label: t.nav.sidebarItems.hr_payroll,
          isCurrent: false,
          onClick: () => navigate({ view: 'hr_payroll', detail: null }),
        });
      } else if (
        v === 'fin_ledger' ||
        v === 'fin_income' ||
        v === 'fin_expense' ||
        v === 'fin_periods'
      ) {
        addGroupIfNotRoot(c.accountingGroupLabel, 'fin_dashboard');
        segments.push({
          id: 'view-ledger',
          label: t.nav.sidebarItems.fin_ledger,
          isCurrent: false,
          onClick: () => navigate({ view: 'fin_ledger', detail: null }),
        });
        const lTab: LedgerTabKey =
          v === 'fin_income'
            ? 'income'
            : v === 'fin_expense'
              ? 'expense'
              : v === 'fin_periods'
                ? 'periods'
                : currentLocation.ledgerTab || 'income';
        const tabLabel =
          lTab === 'income'
            ? c.ledgerIncomeTab
            : lTab === 'expense'
              ? c.ledgerExpenseTab
              : c.ledgerPeriodsTab;
        segments.push({
          id: `ledger-tab-${lTab}`,
          label: tabLabel,
          isCurrent: false,
          onClick: () => setLedgerTabLocation(lTab, 'fin_ledger'),
        });
      } else if (v === 'fin_coa_journal' || v === 'fin_capital') {
        addGroupIfNotRoot(c.accountingGroupLabel, 'fin_dashboard');
        segments.push({
          id: 'view-coa',
          label: t.nav.sidebarItems.fin_coa_journal,
          isCurrent: false,
          onClick: () => navigate({ view: 'fin_coa_journal', coaTab: 'coa', detail: null }),
        });
        const cTab: CoaTabKey =
          v === 'fin_capital' ? 'equity' : currentLocation.coaTab || 'coa';
        const tabLabel =
          cTab === 'equity'
            ? c.coaTabEquity
            : cTab === 'journal'
              ? c.coaTabJournal
              : c.coaTabCoa;
        segments.push({
          id: `coa-tab-${cTab}`,
          label: tabLabel,
          isCurrent: false,
          onClick: () => setCoaTabLocation(cTab),
        });
      } else if (v === 'fin_statements' || v === 'fin_tax' || v === 'fin_reports') {
        addGroupIfNotRoot(c.accountingGroupLabel, 'fin_dashboard');
        segments.push({
          id: `view-${v}`,
          label: t.nav.views[v],
          isCurrent: false,
          onClick: () => navigate({ view: v, detail: null }),
        });
      } else if (v === 'dashboard' || v === 'rab' || v === 'ahsp' || v === 'database' || v === 'history') {
        if (v === 'rab' && activeProject?.isPipelineDraft) {
          segments.push({
            id: 'group-pipeline-draft',
            label: t.nav.sidebarItems.pipeline,
            isCurrent: false,
            onClick: () => navigate({ view: 'pipeline', detail: null }),
          });
        } else if (userRole !== 'Estimator') {
          addGroupIfNotRoot(c.rabGroupLabel, 'dashboard');
        }
        if (v === 'rab' && activeProject) {
          segments.push({
            id: `proj-${activeProject.id}`,
            label: `${activeProject.code} — ${activeProject.name}`,
            isCurrent: false,
            onClick: () => navigate({ view: 'rab', projectId: activeProject.id, detail: null }),
          });
        }
        segments.push({
          id: `view-${v}`,
          label: t.nav.views[v],
          isCurrent: false,
          onClick: () => navigate({ view: v, detail: null }),
        });
      } else if (v.startsWith('pm_')) {
        if (activeProject) {
          segments.push({
            id: `pm-proj-${activeProject.id}`,
            label: `${activeProject.code} — ${activeProject.name}`,
            isCurrent: false,
            onClick: () => navigate({ view: 'pm_overview', projectId: activeProject.id, detail: null }),
          });
        }
        segments.push({
          id: `view-${v}`,
          label: t.nav.views[v],
          isCurrent: false,
          onClick: () => navigate({ view: v, detail: null }),
        });
      } else {
        segments.push({
          id: `view-${v}`,
          label: t.nav.views[v],
          isCurrent: false,
          onClick: () => navigate({ view: v, detail: null }),
        });
      }
    }

    if (detail) {
      let detailLabel = detail.label;
      if (detail.kind === 'pipeline_deal') {
        detailLabel = `${c.detailPipelinePrefix}: ${detail.label}`;
      } else if (detail.kind === 'rab_item') {
        detailLabel = `${c.detailRabItemPrefix}: ${detail.label}`;
      } else if (detail.kind === 'ahsp_recipe') {
        detailLabel = `${c.detailAhspPrefix}: ${detail.label}`;
      } else if (detail.kind === 'vendor') {
        detailLabel = `${c.detailVendorPrefix}: ${detail.label}`;
      } else if (detail.kind === 'hr_employee') {
        detailLabel = `${c.detailHrEmployeePrefix}: ${detail.label}`;
      } else if (detail.kind === 'income_tx') {
        detailLabel = `${c.detailInvoiceIncomePrefix}: ${detail.label}`;
      } else if (detail.kind === 'expense_tx') {
        detailLabel = `${c.detailInvoiceExpensePrefix}: ${detail.label}`;
      } else if (detail.kind === 'journal_entry') {
        detailLabel = `${c.detailJournalPrefix}: ${detail.label}`;
      } else if (detail.kind === 'price_history') {
        detailLabel = `${c.detailPriceHistoryPrefix}: ${detail.label}`;
      }
      segments.push({
        id: `detail-${detail.kind}-${detail.id}`,
        label: detailLabel,
        isCurrent: true,
      });
    }

    // Mark only the last segment as current and remove its onClick
    return segments.map((seg, idx) =>
      idx === segments.length - 1
        ? { ...seg, isCurrent: true, onClick: undefined }
        : { ...seg, isCurrent: false },
    );
  }, [
    activeProject,
    currentLocation,
    navigate,
    setCoaTabLocation,
    setLedgerTabLocation,
    t,
    userRole,
  ]);

  const value = useMemo<NavigationContextValue>(
    () => ({
      location: currentLocation,
      canGoBack: historyState.index > 0,
      canGoForward: historyState.index < historyState.stack.length - 1,
      isRefreshing,
      lastRefreshedAt,
      refreshError,
      breadcrumbs,
      navigate,
      setProjectLocation,
      setLedgerTabLocation,
      setCoaTabLocation,
      openDetail,
      closeDetail,
      goBack,
      goForward,
      refreshFromSupabase,
    }),
    [
      breadcrumbs,
      closeDetail,
      currentLocation,
      goBack,
      goForward,
      historyState.index,
      historyState.stack.length,
      isRefreshing,
      lastRefreshedAt,
      navigate,
      openDetail,
      refreshError,
      refreshFromSupabase,
      setCoaTabLocation,
      setLedgerTabLocation,
      setProjectLocation,
    ],
  );

  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

export function useNavigation(): NavigationContextValue {
  const ctx = useContext(NavigationContext);
  if (!ctx) {
    throw new Error('useNavigation must be used within NavigationProvider');
  }
  return ctx;
}

export function useOptionalNavigation(): NavigationContextValue | null {
  return useContext(NavigationContext);
}
