export type AuthType = 'password' | 'passToken';

export interface XiaomiPublicConfig {
  userId: string;
  authType: AuthType;
  did: string;
  deviceName: string;
  hasPassword: boolean;
  hasPassToken: boolean;
}

export interface DeepSeekPublicConfig {
  hasApiKey: boolean;
  apiKeyHint: string;
  baseURL: string;
  model: string;
  systemPrompt: string;
  triggerKeywords: string[];
  historyRounds: number;
  maxReplyChars: number;
}

export interface PublicConfig {
  xiaomi: XiaomiPublicConfig;
  deepseek: DeepSeekPublicConfig;
}

export interface ConfigResponse {
  configured: boolean;
  config: PublicConfig;
}

/** Editable form state. Secret fields are deliberately empty after a load. */
export interface DraftConfig {
  xiaomi: {
    userId: string;
    authType: AuthType;
    password: string;
    passToken: string;
    did: string;
    deviceName: string;
  };
  deepseek: {
    apiKey: string;
    baseURL: string;
    model: string;
    systemPrompt: string;
    triggerKeywords: string;
    historyRounds: string;
    maxReplyChars: string;
  };
}

export interface PublicDevice {
  did: string;
  name: string;
  alias: string;
  hardware: string;
  online: boolean | null;
}

export interface RecentEntry {
  id: number;
  at: number;
  role: 'user' | 'assistant';
  text: string;
  status?: 'ok' | 'error' | 'fallback';
  latencyMs?: number;
}

export interface WorkerStats {
  messagesReceived: number;
  repliesDelivered: number;
  errors: number;
  lastPollAt: number | null;
  lastQueryAt: number | null;
  lastReplyAt: number | null;
}

export interface ServiceStatus {
  state: 'setup_required' | 'stopped' | 'starting' | 'running' | 'error' | string;
  message: string;
  lastError: string | null;
  degraded: boolean;
  device: PublicDevice | null;
  startedAt: string | number | null;
  uptimeMs: number;
  stats: WorkerStats;
  recent: RecentEntry[];
}

export interface LogEntry {
  id: number;
  ts: string;
  level: 'info' | 'success' | 'warn' | 'error' | 'debug' | string;
  msg: string;
}

export interface SaveResult {
  configured: boolean;
  config: PublicConfig;
  status: ServiceStatus;
}

export interface TestResult {
  ok: boolean;
  model: string;
  latencyMs: number;
  reply: string;
}

export interface FieldErrors {
  [field: string]: string;
}
