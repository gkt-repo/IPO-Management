import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { API_PATHS, ApiError, StaleSessionError, apiRequest } from '../lib/api';
import type {
  DashboardSummary,
  IpoItem,
  NotificationItem,
  NotificationPreferences,
  RefreshJobProgress,
  RefreshTriggerResponse,
  SavedPan,
  ToggleAppliedResponse,
} from '../types/api';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

interface RefreshState {
  isRefreshing: boolean;
  activeJobId: string | null;
  totalIpos: number;
  processedIpos: number;
  statusMessage: string | null;
  lastTriggerTime: number | null;
  completionTick: number;
}

const INITIAL_REFRESH: RefreshState = {
  isRefreshing: false,
  activeJobId: null,
  totalIpos: 0,
  processedIpos: 0,
  statusMessage: null,
  lastTriggerTime: null,
  completionTick: 0,
};

interface AppDataContextValue {
  // PANs
  pans: SavedPan[];
  isLoadingPans: boolean;
  panError: string | null;
  fetchPans: () => Promise<void>;
  addPan: (params: { pan: string; consent: boolean; label?: string }) => Promise<{ ok: boolean; message?: string; isDuplicate?: boolean }>;
  updatePanLabel: (panId: string, label: string) => Promise<{ ok: boolean; message?: string }>;
  deletePan: (panId: string) => Promise<{ ok: boolean; message?: string }>;

  // IPOs & summary
  ipos: IpoItem[];
  summary: DashboardSummary | null;
  isLoadingIpos: boolean;
  ipoError: string | null;
  fetchIposAndSummary: (options?: { silent?: boolean }) => Promise<void>;
  toggleApplied: (ipoId: string, panId?: string | null) => Promise<boolean>;
  setAppliedPans: (ipoId: string, selectedPanIds: string[]) => Promise<boolean>;

  // Refresh jobs
  refreshState: RefreshState;
  triggerAppOpenRefresh: () => Promise<void>;
  triggerManualRefresh: (panId?: string | null) => Promise<void>;

  // Notifications
  notifications: NotificationItem[];
  unreadCount: number;
  isLoadingNotifications: boolean;
  notificationError: string | null;
  preferences: NotificationPreferences;
  isSavingPreferences: boolean;
  fetchUnreadCount: () => Promise<void>;
  fetchNotifications: (options?: { silent?: boolean }) => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  fetchPreferences: () => Promise<void>;
  updatePreferences: (patch: {
    pushNotificationsEnabled?: boolean;
    emailNotificationsEnabled?: boolean;
  }) => Promise<boolean>;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

const DEFAULT_PREFS: NotificationPreferences = {
  pushNotificationsEnabled: true,
  emailNotificationsEnabled: false,
  pushConfigured: false,
  emailConfigured: false,
  activeDeviceCount: 0,
};

function readCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeCache(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function AppDataProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const { showToast } = useToast();
  const userId = user?.id ?? null;

  const [pans, setPans] = useState<SavedPan[]>([]);
  const [isLoadingPans, setIsLoadingPans] = useState(false);
  const [panError, setPanError] = useState<string | null>(null);

  const [ipos, setIpos] = useState<IpoItem[]>([]);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [isLoadingIpos, setIsLoadingIpos] = useState(false);
  const [ipoError, setIpoError] = useState<string | null>(null);

  const [refreshState, setRefreshState] = useState<RefreshState>(INITIAL_REFRESH);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoadingNotifications, setIsLoadingNotifications] = useState(false);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_PREFS);
  const [isSavingPreferences, setIsSavingPreferences] = useState(false);

  const pollTimerRef = useRef<number | null>(null);
  const pollingInFlightRef = useRef(false);
  const activeUserRef = useRef<string | null>(null);
  const iposRef = useRef<IpoItem[]>([]);
  const refreshRef = useRef<RefreshState>(INITIAL_REFRESH);

  useEffect(() => {
    iposRef.current = ipos;
  }, [ipos]);

  useEffect(() => {
    refreshRef.current = refreshState;
  }, [refreshState]);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current != null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    pollingInFlightRef.current = false;
  }, []);

  // Reset all account-scoped state when user switches or logs out.
  useEffect(() => {
    activeUserRef.current = userId;
    stopPolling();
    setPans([]);
    setPanError(null);
    setIpos([]);
    setSummary(null);
    setIpoError(null);
    setRefreshState(INITIAL_REFRESH);
    setNotifications([]);
    setUnreadCount(0);
    setNotificationError(null);
    setPreferences(DEFAULT_PREFS);
  }, [userId, stopPolling]);

  const fetchPans = useCallback(async () => {
    const uid = activeUserRef.current;
    if (!uid) return;
    setIsLoadingPans(true);
    setPanError(null);
    try {
      const res = await apiRequest<{ pans?: SavedPan[]; pan?: SavedPan }>(API_PATHS.pan);
      if (activeUserRef.current !== uid) return;
      const list = res.pans ?? (res.pan ? [res.pan] : []);
      setPans(list);
      setIsLoadingPans(false);
    } catch (err) {
      if (err instanceof StaleSessionError || activeUserRef.current !== uid) return;
      setPanError(err instanceof ApiError ? err.message : 'Failed to fetch saved PANs');
      setIsLoadingPans(false);
    }
  }, []);

  const fetchUnreadCount = useCallback(async () => {
    const uid = activeUserRef.current;
    if (!uid) return;
    try {
      const res = await apiRequest<{ unreadCount: number }>(API_PATHS.notificationsUnreadCount);
      if (activeUserRef.current !== uid) return;
      setUnreadCount(Number(res.unreadCount) || 0);
    } catch {
      // Keep last known unread badge count on transient errors.
    }
  }, []);

  const fetchIposAndSummary = useCallback(async (options?: { silent?: boolean }) => {
    const uid = activeUserRef.current;
    if (!uid) return;
    const silent = options?.silent ?? false;

    if (iposRef.current.length === 0) {
      const cachedIpos = readCache<IpoItem[]>(`cached_ipos_list:${uid}`);
      const cachedSummary = readCache<DashboardSummary>(`cached_dashboard_summary:${uid}`);
      if (cachedIpos && cachedIpos.length > 0) {
        setIpos(cachedIpos);
        if (cachedSummary) setSummary(cachedSummary);
      } else if (!silent) {
        setIsLoadingIpos(true);
      }
    }

    if (!silent) {
      setIpoError(null);
    }

    try {
      const list = await apiRequest<IpoItem[]>(API_PATHS.ipoList);
      if (activeUserRef.current !== uid) return;
      setIpos(list);
      setIsLoadingIpos(false);
      setIpoError(null);
      writeCache(`cached_ipos_list:${uid}`, list);

      try {
        const summaryRes = await apiRequest<DashboardSummary>(API_PATHS.dashboard);
        if (activeUserRef.current !== uid) return;
        setSummary(summaryRes);
        writeCache(`cached_dashboard_summary:${uid}`, summaryRes);
      } catch {
        // Keep catalogue usable even if summary request fails
      }
    } catch (err) {
      if (err instanceof StaleSessionError || activeUserRef.current !== uid) return;
      setIsLoadingIpos(false);
      setIpoError(
        iposRef.current.length === 0
          ? 'Failed to load IPO data.'
          : 'Could not refresh schedules. Showing saved data; dates may be outdated.',
      );
    }
  }, []);

  const startPolling = useCallback(
    (jobId: string, uid: string) => {
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (activeUserRef.current !== uid) {
          stopPolling();
          return;
        }
        if (pollingInFlightRef.current) return;
        pollingInFlightRef.current = true;
        try {
          const progress = await apiRequest<RefreshJobProgress>(`${API_PATHS.refresh}/${jobId}`);
          if (activeUserRef.current !== uid) {
            stopPolling();
            return;
          }
          const processed = Number(progress.processedIpos) || 0;
          const total = Number(progress.totalIpos) || refreshRef.current.totalIpos;

          if (progress.status === 'COMPLETED' || progress.status === 'FAILED') {
            stopPolling();
            const message =
              progress.status === 'COMPLETED'
                ? 'Allotment scan up to date'
                : progress.errorSummary || 'Scan completed with notices';
            setRefreshState((prev) => ({
              ...prev,
              isRefreshing: false,
              activeJobId: null,
              processedIpos: processed,
              totalIpos: total,
              statusMessage: message,
              completionTick: prev.completionTick + 1,
            }));
            showToast(message, { variant: progress.status === 'COMPLETED' ? 'success' : 'info' });
            void fetchIposAndSummary({ silent: true });
            void fetchUnreadCount();
          } else {
            setRefreshState((prev) => ({
              ...prev,
              processedIpos: processed,
              totalIpos: total,
              statusMessage: `Checked ${processed} of ${total} PAN check${total === 1 ? '' : 's'}...`,
            }));
          }
        } catch {
          stopPolling();
          if (activeUserRef.current !== uid) return;
          setRefreshState((prev) => ({ ...prev, isRefreshing: false, activeJobId: null }));
        } finally {
          pollingInFlightRef.current = false;
        }
      }, 2000);
    },
    [fetchIposAndSummary, fetchUnreadCount, showToast, stopPolling],
  );

  const startRefresh = useCallback(
    async (force: boolean, panId?: string | null) => {
      const uid = activeUserRef.current;
      if (!uid) return;
      if (refreshRef.current.isRefreshing) return;

      setRefreshState((prev) => ({
        ...prev,
        isRefreshing: true,
        lastTriggerTime: Date.now(),
        processedIpos: 0,
        statusMessage: 'Checking allotment status in background...',
      }));

      try {
        const panQuery = panId ? `&panId=${encodeURIComponent(panId)}` : '';
        const res = await apiRequest<RefreshTriggerResponse>(
          `${API_PATHS.refresh}?force=${force ? 'true' : 'false'}${panQuery}`,
          { method: 'POST' },
        );
        if (activeUserRef.current !== uid) return;

        const message = res.message || 'Refresh initiated';
        if (res.status === 'COMPLETED') {
          setRefreshState((prev) => ({
            ...prev,
            isRefreshing: false,
            activeJobId: null,
            statusMessage: message,
            completionTick: prev.completionTick + 1,
          }));
          if (force) {
            showToast(message, { variant: 'success' });
          }
          void fetchIposAndSummary({ silent: true });
          void fetchUnreadCount();
          return;
        }

        if (res.jobId) {
          setRefreshState((prev) => ({
            ...prev,
            activeJobId: res.jobId ?? null,
            totalIpos: Number(res.totalIpos) || 0,
            statusMessage: 'Scanning registrars for allotment results...',
          }));
          startPolling(res.jobId, uid);
        } else {
          setRefreshState((prev) => ({
            ...prev,
            isRefreshing: false,
            activeJobId: null,
            statusMessage: message,
          }));
        }
      } catch (err) {
        if (err instanceof StaleSessionError || activeUserRef.current !== uid) return;
        const msg =
          err instanceof ApiError
            ? err.message
            : 'Refresh bypassed: showing cached results';
        setRefreshState((prev) => ({
          ...prev,
          isRefreshing: false,
          activeJobId: null,
          statusMessage: msg,
        }));
        if (force) {
          showToast(msg, { variant: 'error' });
        }
      }
    },
    [fetchIposAndSummary, fetchUnreadCount, showToast, startPolling],
  );

  const triggerAppOpenRefresh = useCallback(async () => {
    if (!activeUserRef.current) return;
    if (refreshRef.current.isRefreshing) return;
    const last = refreshRef.current.lastTriggerTime;
    if (last && Date.now() - last < 15_000) return;
    await startRefresh(false);
  }, [startRefresh]);

  const triggerManualRefresh = useCallback(
    async (panId?: string | null) => {
      if (!activeUserRef.current || refreshRef.current.isRefreshing) return;
      await startRefresh(true, panId);
    },
    [startRefresh],
  );

  const applyServerToggleResponse = useCallback(
    (ipoId: string, data: ToggleAppliedResponse) => {
      const uid = activeUserRef.current;
      const aggApplied = data.aggregatedHasApplied ?? data.hasApplied;
      const aggStatus = data.aggregatedStatus ?? data.status;

      setIpos((prev) => {
        const next = prev.map((ipo) => {
          if (ipo.id !== ipoId) return ipo;
          const nextChecks = data.panChecks ?? ipo.panChecks;
          const allottedChecks = nextChecks.filter((c) => c.status === 'ALLOTTED');
          const allottedSum = allottedChecks.some((c) => c.allottedQuantity != null)
            ? allottedChecks.reduce((acc, c) => acc + (c.allottedQuantity ?? 0), 0)
            : null;
          return {
            ...ipo,
            hasApplied: aggApplied ?? ipo.hasApplied,
            status: aggStatus ?? ipo.status,
            appliedPanCount: data.appliedPanCount ?? nextChecks.length,
            allottedPanCount: data.allottedPanCount ?? allottedChecks.length,
            panChecks: nextChecks,
            allottedQuantity: allottedSum,
            lastCheckedAt: aggApplied === false ? null : ipo.lastCheckedAt,
            diagnosticMessage: aggApplied === false ? null : ipo.diagnosticMessage,
          };
        });
        if (uid) writeCache(`cached_ipos_list:${uid}`, next);
        return next;
      });
    },
    [],
  );

  const refreshSummarySilent = useCallback(async () => {
    const uid = activeUserRef.current;
    if (!uid) return;
    try {
      const summaryRes = await apiRequest<DashboardSummary>(API_PATHS.dashboard);
      if (activeUserRef.current !== uid) return;
      setSummary(summaryRes);
      writeCache(`cached_dashboard_summary:${uid}`, summaryRes);
    } catch {
      // Non-fatal after toggle
    }
  }, []);

  const toggleApplied = useCallback(
    async (ipoId: string, panId?: string | null) => {
      const uid = activeUserRef.current;
      if (!uid) return false;
      try {
        const payload = await apiRequest<ToggleAppliedResponse>(
          `${API_PATHS.ipoList}/${ipoId}/toggle-applied`,
          {
            method: 'POST',
            body: panId ? { panId } : {},
          },
        );
        if (activeUserRef.current !== uid) return false;
        applyServerToggleResponse(ipoId, payload);
        void refreshSummarySilent();
        return true;
      } catch (err) {
        if (err instanceof StaleSessionError || activeUserRef.current !== uid) return false;
        showToast(err instanceof ApiError ? err.message : 'Could not update application status.', {
          variant: 'error',
        });
        void fetchIposAndSummary({ silent: true });
        return false;
      }
    },
    [applyServerToggleResponse, fetchIposAndSummary, refreshSummarySilent, showToast],
  );

  const setAppliedPans = useCallback(
    async (ipoId: string, selectedPanIds: string[]) => {
      const uid = activeUserRef.current;
      if (!uid) return false;
      try {
        const payload = await apiRequest<ToggleAppliedResponse>(
          `${API_PATHS.ipoList}/${ipoId}/applied-pans`,
          {
            method: 'PUT',
            body: { selectedPanIds },
          },
        );
        if (activeUserRef.current !== uid) return false;
        applyServerToggleResponse(ipoId, payload);
        void refreshSummarySilent();
        return true;
      } catch (err) {
        if (err instanceof StaleSessionError || activeUserRef.current !== uid) return false;
        void fetchIposAndSummary({ silent: true });
        return false;
      }
    },
    [applyServerToggleResponse, fetchIposAndSummary, refreshSummarySilent],
  );

  const addPan = useCallback(
    async ({ pan, consent, label }: { pan: string; consent: boolean; label?: string }) => {
      const uid = activeUserRef.current;
      if (!uid) return { ok: false, message: 'Not authenticated' };
      setIsLoadingPans(true);
      setPanError(null);
      try {
        const cleanLabel = label?.trim();
        const res = await apiRequest<{ pan: SavedPan }>(API_PATHS.pan, {
          method: 'POST',
          body: {
            pan: pan.trim().toUpperCase(),
            consent,
            ...(cleanLabel ? { label: cleanLabel } : {}),
          },
        });
        if (activeUserRef.current !== uid) return { ok: false };
        setPans((prev) => [...prev, res.pan]);
        setIsLoadingPans(false);
        void fetchIposAndSummary({ silent: true });
        return { ok: true };
      } catch (err) {
        if (err instanceof StaleSessionError || activeUserRef.current !== uid) return { ok: false };
        const isDuplicate = err instanceof ApiError && err.status === 409;
        const message = isDuplicate
          ? 'This PAN card is already added to your account.'
          : err instanceof ApiError
            ? err.message
            : 'Failed to add PAN';
        setPanError(message);
        setIsLoadingPans(false);
        return { ok: false, message, isDuplicate };
      }
    },
    [fetchIposAndSummary],
  );

  const updatePanLabel = useCallback(
    async (panId: string, label: string) => {
      const uid = activeUserRef.current;
      if (!uid) return { ok: false };
      setIsLoadingPans(true);
      setPanError(null);
      try {
        const res = await apiRequest<{ pan: SavedPan }>(`${API_PATHS.pan}/${panId}`, {
          method: 'PATCH',
          body: { label: label.trim() },
        });
        if (activeUserRef.current !== uid) return { ok: false };
        setPans((prev) => prev.map((p) => (p.id === panId ? res.pan : p)));
        setIsLoadingPans(false);
        void fetchIposAndSummary({ silent: true });
        return { ok: true };
      } catch (err) {
        if (err instanceof StaleSessionError || activeUserRef.current !== uid) return { ok: false };
        const message = err instanceof ApiError ? err.message : 'Failed to update PAN label';
        setPanError(message);
        setIsLoadingPans(false);
        return { ok: false, message };
      }
    },
    [fetchIposAndSummary],
  );

  const deletePan = useCallback(
    async (panId: string) => {
      const uid = activeUserRef.current;
      if (!uid) return { ok: false };
      setIsLoadingPans(true);
      setPanError(null);
      try {
        await apiRequest(`${API_PATHS.pan}/${panId}`, { method: 'DELETE' });
        if (activeUserRef.current !== uid) return { ok: false };
        setPans((prev) => prev.filter((p) => p.id !== panId));
        setIsLoadingPans(false);
        void fetchIposAndSummary();
        return { ok: true };
      } catch (err) {
        if (err instanceof StaleSessionError || activeUserRef.current !== uid) return { ok: false };
        const message = err instanceof ApiError ? err.message : 'Failed to delete PAN';
        setPanError(message);
        setIsLoadingPans(false);
        return { ok: false, message };
      }
    },
    [fetchIposAndSummary],
  );

  const fetchNotifications = useCallback(async (options?: { silent?: boolean }) => {
    const uid = activeUserRef.current;
    if (!uid) return;
    if (!options?.silent) {
      setIsLoadingNotifications(true);
      setNotificationError(null);
    }
    try {
      const res = await apiRequest<{ items?: NotificationItem[]; unreadCount?: number }>(
        API_PATHS.notifications,
      );
      if (activeUserRef.current !== uid) return;
      const items = res.items ?? [];
      setNotifications(items);
      setUnreadCount(
        typeof res.unreadCount === 'number'
          ? res.unreadCount
          : items.filter((i) => !i.readAt).length,
      );
      setIsLoadingNotifications(false);
      setNotificationError(null);
    } catch (err) {
      if (err instanceof StaleSessionError || activeUserRef.current !== uid) return;
      setIsLoadingNotifications(false);
      setNotificationError('Could not load notifications right now.');
    }
  }, []);

  const markNotificationRead = useCallback(
    async (id: string) => {
      const uid = activeUserRef.current;
      if (!uid) return;
      let decremented = false;
      setNotifications((prev) =>
        prev.map((item) => {
          if (item.id === id && !item.readAt) {
            decremented = true;
            return { ...item, readAt: new Date().toISOString() };
          }
          return item;
        }),
      );
      if (decremented) setUnreadCount((c) => Math.max(0, c - 1));
      try {
        await apiRequest(`${API_PATHS.notifications}/${id}/read`, { method: 'POST' });
      } catch {
        if (activeUserRef.current !== uid) return;
        void fetchNotifications({ silent: true });
      }
    },
    [fetchNotifications],
  );

  const markAllNotificationsRead = useCallback(async () => {
    const uid = activeUserRef.current;
    if (!uid) return;
    const nowIso = new Date().toISOString();
    setNotifications((prev) => prev.map((item) => (item.readAt ? item : { ...item, readAt: nowIso })));
    setUnreadCount(0);
    try {
      await apiRequest(API_PATHS.notificationsReadAll, { method: 'POST' });
    } catch {
      if (activeUserRef.current !== uid) return;
      void fetchNotifications({ silent: true });
    }
  }, [fetchNotifications]);

  const fetchPreferences = useCallback(async () => {
    const uid = activeUserRef.current;
    if (!uid) return;
    try {
      const res = await apiRequest<NotificationPreferences>(API_PATHS.notificationPreferences);
      if (activeUserRef.current !== uid) return;
      setPreferences(res);
    } catch {
      // non-fatal
    }
  }, []);

  const updatePreferences = useCallback(
    async (patch: { pushNotificationsEnabled?: boolean; emailNotificationsEnabled?: boolean }) => {
      const uid = activeUserRef.current;
      if (!uid) return false;
      setIsSavingPreferences(true);
      try {
        const res = await apiRequest<NotificationPreferences>(API_PATHS.notificationPreferences, {
          method: 'PUT',
          body: patch,
        });
        if (activeUserRef.current !== uid) return false;
        setPreferences(res);
        setIsSavingPreferences(false);
        return true;
      } catch {
        if (activeUserRef.current !== uid) return false;
        setIsSavingPreferences(false);
        return false;
      }
    },
    [],
  );

  // Initial load on sign-in
  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    void fetchPans();
    void fetchIposAndSummary();
    void fetchUnreadCount();
    void triggerAppOpenRefresh();
  }, [isAuthenticated, userId, fetchPans, fetchIposAndSummary, fetchUnreadCount, triggerAppOpenRefresh]);

  // Refresh data & badge when user returns to the browser tab
  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchIposAndSummary({ silent: true });
        void fetchUnreadCount();
        void triggerAppOpenRefresh();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    // Gentle 60s unread count polling while visible
    const badgeTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchUnreadCount();
      }
    }, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(badgeTimer);
    };
  }, [isAuthenticated, userId, fetchIposAndSummary, fetchUnreadCount, triggerAppOpenRefresh]);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const value = useMemo<AppDataContextValue>(
    () => ({
      pans,
      isLoadingPans,
      panError,
      fetchPans,
      addPan,
      updatePanLabel,
      deletePan,
      ipos,
      summary,
      isLoadingIpos,
      ipoError,
      fetchIposAndSummary,
      toggleApplied,
      setAppliedPans,
      refreshState,
      triggerAppOpenRefresh,
      triggerManualRefresh,
      notifications,
      unreadCount,
      isLoadingNotifications,
      notificationError,
      preferences,
      isSavingPreferences,
      fetchUnreadCount,
      fetchNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      fetchPreferences,
      updatePreferences,
    }),
    [
      pans,
      isLoadingPans,
      panError,
      fetchPans,
      addPan,
      updatePanLabel,
      deletePan,
      ipos,
      summary,
      isLoadingIpos,
      ipoError,
      fetchIposAndSummary,
      toggleApplied,
      setAppliedPans,
      refreshState,
      triggerAppOpenRefresh,
      triggerManualRefresh,
      notifications,
      unreadCount,
      isLoadingNotifications,
      notificationError,
      preferences,
      isSavingPreferences,
      fetchUnreadCount,
      fetchNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      fetchPreferences,
      updatePreferences,
    ],
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData() {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData must be used within AppDataProvider');
  return ctx;
}
