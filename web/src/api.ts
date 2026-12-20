import type { FieldErrors } from './types';

export class ApiError extends Error {
  status: number;
  code: string;
  fields: FieldErrors | null;

  constructor(status: number, code: string, message: string, fields: FieldErrors | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

interface ApiOptions {
  method?: string;
  body?: unknown;
}

export async function api<T>(url: string, { method = 'GET', body }: ApiOptions = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', '无法连接 NAS 上的服务，请检查网络或服务状态。');
  }

  let payload: Record<string, unknown> = {};
  const raw = await response.text();
  if (raw) {
    try {
      payload = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      payload = {};
    }
  }

  if (!response.ok) {
    const detail = (payload.error ?? {}) as { code?: string; message?: string; fields?: FieldErrors };
    throw new ApiError(
      response.status,
      detail.code || `HTTP_${response.status}`,
      detail.message || `请求失败（${response.status}）`,
      detail.fields || null,
    );
  }
  return payload as T;
}
