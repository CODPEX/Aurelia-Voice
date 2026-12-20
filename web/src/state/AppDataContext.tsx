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
import { Alert, Snackbar } from '@mui/material';
import { ApiError, api } from '../api';
import { configToDraft } from '../utils';
import type {
  ConfigResponse,
  DraftConfig,
  FieldErrors,
  LogEntry,
  PublicConfig,
  SaveResult,
  ServiceStatus,
} from '../types';

type NoticeSeverity = 'success' | 'info' | 'warning' | 'error';

interface Notice {
  id: number;
  message: string;
  severity: NoticeSeverity;
}

interface AppDataContextValue {
  config: PublicConfig | null;
  draft: DraftConfig | null;
  status: ServiceStatus | null;
  logs: LogEntry[];
  loading: boolean;
  offline: boolean;
  lastSyncAt: number | null;
  dirty: boolean;
  saving: boolean;
  controlling: string | null;
  fieldErrors: FieldErrors;
  updateXiaomi: (patch: Partial<DraftConfig['xiaomi']>) => void;
  updateDeepSeek: (patch: Partial<DraftConfig['deepseek']>) => void;
  setFieldErrors: (errors: FieldErrors) => void;
  clearFieldError: (field: string) => void;
  saveConfig: () => Promise<SaveResult>;
  control: (action: 'start' | 'stop' | 'restart') => Promise<ServiceStatus | null>;
  refreshStatus: () => Promise<void>;
  refreshLogs: () => Promise<void>;
  reloadConfig: () => Promise<void>;
  notify: (message: string, severity?: NoticeSeverity) => void;
  handleApiError: (error: unknown) => boolean;
}

const AppDataContext = createContext<AppDataContextValue | null>(null);

export function useAppData(): AppDataContextValue {
  const value = useContext(AppDataContext);
  if (!value) throw new Error('useAppData must be used inside AppDataProvider');
  return value;
}

interface AppDataProviderProps {
  children: ReactNode;
  onUnauthorized: () => void;
}

export function AppDataProvider({ children, onUnauthorized }: AppDataProviderProps) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [draft, setDraft] = useState<DraftConfig | null>(null);
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [controlling, setControlling] = useState<string | null>(null);
  const [fieldErrors, setFieldErrorsState] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const mounted = useRef(true);
  const polling = useRef(false);
  const unauthorizedRef = useRef(onUnauthorized);
  unauthorizedRef.current = onUnauthorized;
  const draftRef = useRef<DraftConfig | null>(null);
  draftRef.current = draft;

  const handleApiError = useCallback((error: unknown): boolean => {
    if (error instanceof ApiError && error.status === 401) {
      unauthorizedRef.current();
      return true;
    }
    return false;
  }, []);

  const notify = useCallback((message: string, severity: NoticeSeverity = 'info') => {
    setNotice({ id: Date.now(), message, severity });
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const payload = await api<{ status: ServiceStatus }>('/api/status');
      if (!mounted.current) return;
      setStatus(payload.status);
      setOffline(false);
      setLastSyncAt(Date.now());
    } catch (error) {
      if (handleApiError(error)) return;
      if (mounted.current) setOffline(true);
    }
  }, [handleApiError]);

  const refreshLogs = useCallback(async () => {
    try {
      const payload = await api<{ logs: LogEntry[] }>('/api/logs?after=0&limit=250');
      if (!mounted.current) return;
      setLogs(Array.isArray(payload.logs) ? payload.logs : []);
    } catch (error) {
      handleApiError(error);
    }
  }, [handleApiError]);

  const loadConfig = useCallback(async () => {
    const payload = await api<ConfigResponse>('/api/config');
    if (!mounted.current) return;
    setConfig(payload.config);
    setDraft(configToDraft(payload.config));
  }, []);

  const reloadConfig = useCallback(async () => {
    try {
      await loadConfig();
    } catch (error) {
      if (!handleApiError(error)) {
        notify(error instanceof Error ? error.message : '读取配置失败', 'error');
      }
    }
  }, [handleApiError, loadConfig, notify]);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;

    async function hydrate() {
      const [configResult, statusResult, logsResult] = await Promise.allSettled([
        api<ConfigResponse>('/api/config'),
        api<{ status: ServiceStatus }>('/api/status'),
        api<{ logs: LogEntry[] }>('/api/logs?after=0&limit=250'),
      ]);
      if (cancelled || !mounted.current) return;
      const all = [configResult, statusResult, logsResult];
      if (all.some((result) => result.status === 'rejected' && handleApiError(result.reason))) return;
      if (configResult.status === 'fulfilled') {
        setConfig(configResult.value.config);
        setDraft(configToDraft(configResult.value.config));
      }
      if (statusResult.status === 'fulfilled') {
        setStatus(statusResult.value.status);
        setOffline(false);
        setLastSyncAt(Date.now());
      } else {
        setOffline(true);
      }
      if (logsResult.status === 'fulfilled') {
        setLogs(Array.isArray(logsResult.value.logs) ? logsResult.value.logs : []);
      }
      setLoading(false);
    }

    void hydrate();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || polling.current) return;
      polling.current = true;
      void Promise.allSettled([refreshStatus(), refreshLogs()]).finally(() => {
        polling.current = false;
      });
    }, 2000);

    return () => {
      cancelled = true;
      mounted.current = false;
      window.clearInterval(timer);
    };
  }, [handleApiError, refreshLogs, refreshStatus]);

  const updateXiaomi = useCallback((patch: Partial<DraftConfig['xiaomi']>) => {
    setDraft((current) => (current ? { ...current, xiaomi: { ...current.xiaomi, ...patch } } : current));
  }, []);

  const updateDeepSeek = useCallback((patch: Partial<DraftConfig['deepseek']>) => {
    setDraft((current) => (current ? { ...current, deepseek: { ...current.deepseek, ...patch } } : current));
  }, []);

  const setFieldErrors = useCallback((errors: FieldErrors) => {
    setFieldErrorsState(errors);
  }, []);

  const clearFieldError = useCallback((field: string) => {
    setFieldErrorsState((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }, []);

  const saveConfig = useCallback(async (): Promise<SaveResult> => {
    if (!draftRef.current) throw new Error('配置尚未载入');
    setSaving(true);
    setFieldErrorsState({});
    try {
      const result = await api<SaveResult>('/api/config', {
        method: 'PUT',
        body: draftRef.current,
      });
      if (mounted.current) {
        setConfig(result.config);
        setDraft(configToDraft(result.config));
        setStatus(result.status);
        setOffline(false);
        setLastSyncAt(Date.now());
      }
      void refreshLogs();
      return result;
    } catch (error) {
      if (error instanceof ApiError && error.fields) {
        setFieldErrorsState(error.fields);
      }
      throw error;
    } finally {
      if (mounted.current) setSaving(false);
    }
  }, [refreshLogs]);

  const control = useCallback(
    async (action: 'start' | 'stop' | 'restart'): Promise<ServiceStatus | null> => {
      setControlling(action);
      try {
        const payload = await api<{ status: ServiceStatus }>('/api/control', {
          method: 'POST',
          body: { action },
        });
        if (mounted.current) {
          setStatus(payload.status);
          setOffline(false);
          setLastSyncAt(Date.now());
        }
        void refreshLogs();
        return payload.status;
      } catch (error) {
        if (handleApiError(error)) return null;
        throw error;
      } finally {
        if (mounted.current) setControlling(null);
      }
    },
    [handleApiError, refreshLogs],
  );

  const dirty = useMemo(() => {
    if (!config || !draft) return false;
    return JSON.stringify(draft) !== JSON.stringify(configToDraft(config));
  }, [config, draft]);

  const value = useMemo<AppDataContextValue>(
    () => ({
      config,
      draft,
      status,
      logs,
      loading,
      offline,
      lastSyncAt,
      dirty,
      saving,
      controlling,
      fieldErrors,
      updateXiaomi,
      updateDeepSeek,
      setFieldErrors,
      clearFieldError,
      saveConfig,
      control,
      refreshStatus,
      refreshLogs,
      reloadConfig,
      notify,
      handleApiError,
    }),
    [
      config,
      draft,
      status,
      logs,
      loading,
      offline,
      lastSyncAt,
      dirty,
      saving,
      controlling,
      fieldErrors,
      updateXiaomi,
      updateDeepSeek,
      setFieldErrors,
      clearFieldError,
      saveConfig,
      control,
      refreshStatus,
      refreshLogs,
      reloadConfig,
      notify,
      handleApiError,
    ],
  );

  return (
    <AppDataContext.Provider value={value}>
      {children}
      <Snackbar
        key={notice?.id}
        open={Boolean(notice)}
        autoHideDuration={4200}
        onClose={() => setNotice(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          onClose={() => setNotice(null)}
          severity={notice?.severity || 'info'}
          variant="filled"
          sx={{ minWidth: { xs: 260, sm: 330 }, boxShadow: 5 }}
        >
          {notice?.message}
        </Alert>
      </Snackbar>
    </AppDataContext.Provider>
  );
}
