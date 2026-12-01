import { useQuery } from '@tanstack/react-query';
import type { MeResponse, PageResult } from '../shared/contracts';
import { API, request } from './api';

export const accountRoot = '/account';
export const isRevision = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export function useAccountRead<T>(me: MeResponse, path: string, validate: (data: T) => boolean) {
  return useQuery({
    queryKey: ['account', me.user!.id, me.giteaUrl, path],
    queryFn: async ({ signal }) => {
      const data = await request<T>(API + accountRoot + path, signal, { cache: 'no-store' });
      if (!validate(data)) throw Error('账户信息返回不完整。');
      return data;
    },
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

export function validAccountPage<T>(value: PageResult<T>, page: number, valid: (item: T) => boolean, id: (item: T) => string | number) {
  return !!value && value.page === page && typeof value.hasMore === 'boolean' && Array.isArray(value.items) &&
    value.items.length <= 20 && value.items.every(valid) && new Set(value.items.map(id)).size === value.items.length;
}

export async function findAccountItem<T>(path: string, valid: (item: T) => boolean, id: (item: T) => string | number, find: (item: T) => boolean) {
  for (let page = 1; page <= 100; page++) {
    const result = await request<PageResult<T>>(`${API + accountRoot + path}?page=${page}`, undefined, { cache: 'no-store' });
    if (!validAccountPage(result, page, valid, id)) throw Error('无法核对账户列表，请稍后再试。');
    const found = result.items.find(find);
    if (found || !result.hasMore) return found;
  }
  throw Error('当前列表超出核对范围，请在 Gitea 账户设置中继续核对。');
}
