export const API = '/api/portal/v1';
export class ApiFailure extends Error { constructor(public status: number, message: string, public code?: string) { super(message); } }
export async function request<T>(url: string, signal?: AbortSignal, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', ...options, signal });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new ApiFailure(response.status, body?.error?.message || '暂时无法完成请求，请稍后重试。', body?.error?.code);
  return body as T;
}
export function post<T>(url: string, csrfToken: string, body: unknown): Promise<T> {
  return request<T>(url, undefined, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(body),
  });
}
