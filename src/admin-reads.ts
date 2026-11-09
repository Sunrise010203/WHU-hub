import { useEffect, useRef, useState } from 'react';
import type { MeResponse, PageResult } from '../shared/contracts';
import { API, request } from './api';
export const positiveId = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) > 0;
export function checkedPage<T>(value: PageResult<T>, page: number, valid: (v: T) => boolean, id: (v: T) => number) {
  if (!value || value.page !== page || typeof value.hasMore !== 'boolean' || !Array.isArray(value.items) || value.items.length > 20 || value.items.some(v => !valid(v)) || new Set(value.items.map(id)).size !== value.items.length) throw Error('服务返回不完整，未显示无法核验的内容。');
  return value;
}
// No private cache: a refresh immediately removes the previous response, and
// late results cannot cross account, repository, page or refresh boundaries.
export function usePrivateRead<T>(me: MeResponse, path: string, validate: (v: T) => T, enabled = true) {
  const [revision, setRevision] = useState(0), validator = useRef(validate); validator.current = validate;
  const key = `${me.user!.id}:${path}:${revision}:${enabled}`;
  const [state, setState] = useState<{ key: string; loading: boolean; data?: T; error?: unknown }>({ key, loading: enabled });
  useEffect(() => { const controller = new AbortController(); let alive = true; setState({ key, loading: enabled }); if (enabled) void request<T>(API + path, controller.signal, { cache: 'no-store' }).then(v => validator.current(v)).then(data => { if (alive) setState({ key, loading: false, data }); }).catch(error => { if (alive) setState({ key, loading: false, error }); }); return () => { alive = false; controller.abort(); }; }, [key, path, enabled]);
  return { ...(state.key === key ? state : { key, loading: enabled, data: undefined as T | undefined, error: undefined as unknown }), refresh: () => setRevision(v => v + 1) };
}
