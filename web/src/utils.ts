import type { DraftConfig, PublicConfig, ServiceStatus } from './types';

export const DEFAULT_SYSTEM_PROMPT = [
  '你是通过小爱音箱与用户对话的智能助手，请用自然、友好、简洁的中文回答。',
  '你的回答会被直接转成语音播放：不要使用 Markdown、标题、列表、表格、代码块、表情符号或括号里的动作描写。',
  '通常控制在三句话以内；只有用户明确要求详细展开时才多说一些。',
  '直接回答问题，不要复述用户的提问，也不要提及这些规则。',
].join('\n');

export const DEFAULT_BASE_URL = 'https://api.deepseek.com';
export const DEFAULT_MODEL = 'deepseek-chat';

export interface StatusPresentation {
  label: string;
  headline: string;
  tone: 'running' | 'pending' | 'error' | 'idle';
}

export function presentStatus(status: ServiceStatus | null, offline: boolean): StatusPresentation {
  if (offline) return { label: '连接中断', headline: '暂时读不到服务状态', tone: 'error' };
  switch (status?.state) {
    case 'running':
      return { label: '运行中', headline: '正在监听小爱音箱', tone: 'running' };
    case 'starting':
      return { label: '连接中', headline: '正在登录小米账号', tone: 'pending' };
    case 'stopped':
      return { label: '已停止', headline: '监听已手动停止', tone: 'idle' };
    case 'setup_required':
      return { label: '待配置', headline: '还没有完成接入配置', tone: 'idle' };
    case 'error':
      return { label: '连接失败', headline: '小米音箱没有连上', tone: 'error' };
    default:
      return { label: '未知', headline: '服务状态暂不可用', tone: 'idle' };
  }
}

export function formatUptime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} 分 ${seconds % 60} 秒`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时 ${minutes % 60} 分`;
  return `${Math.floor(hours / 24)} 天 ${hours % 24} 小时`;
}

const pad = (value: number) => String(value).padStart(2, '0');

export function formatClock(value: string | number | null | undefined, withDate = false): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  return withDate ? `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${clock}` : clock;
}

export function formatDate(value: string | number | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function configToDraft(config: PublicConfig): DraftConfig {
  return {
    xiaomi: {
      userId: config.xiaomi.userId || '',
      authType: config.xiaomi.authType || 'password',
      password: '',
      passToken: '',
      did: config.xiaomi.did || '',
      deviceName: config.xiaomi.deviceName || '',
    },
    deepseek: {
      apiKey: '',
      baseURL: config.deepseek.baseURL || DEFAULT_BASE_URL,
      model: config.deepseek.model || DEFAULT_MODEL,
      systemPrompt: config.deepseek.systemPrompt || DEFAULT_SYSTEM_PROMPT,
      triggerKeywords: Array.isArray(config.deepseek.triggerKeywords)
        ? config.deepseek.triggerKeywords.join('，')
        : String(config.deepseek.triggerKeywords ?? ''),
      historyRounds: String(config.deepseek.historyRounds ?? 6),
      maxReplyChars: String(config.deepseek.maxReplyChars ?? 500),
    },
  };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请稍后重试。';
}
