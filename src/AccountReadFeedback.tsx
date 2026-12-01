import { ApiFailure } from './api';

export function AccountReadFeedback({ error, retry }: { error: unknown; retry: () => void }) {
  if (!error) return <p role="status">正在读取账户信息…</p>;
  if (error instanceof ApiFailure) {
    if (error.code === 'ACCOUNT_DISABLED') return <p className="collab-notice" role="status">当前环境未开启此账户功能。</p>;
    if (error.status === 401 || error.code === 'ACCOUNT_REAUTH_REQUIRED') return <p className="collab-notice" role="alert">需要重新登录并授权账户管理。 <a href="/auth/login" className="text-link">重新登录</a></p>;
  }
  return <p className="inline-error" role="alert">{error instanceof Error ? error.message : '暂时无法读取账户信息。'}{' '}
    <button type="button" className="text-link" onClick={retry}>重新读取</button></p>;
}

export function AccountPagination({ page, next, change, locked }: { page: number; next: boolean; change: (page: number) => void; locked: boolean }) {
  if (page === 1 && !next) return null;
  return <nav className="account-pagination" aria-label="账户列表分页">
    <button type="button" className="button secondary small" disabled={page === 1 || locked} onClick={() => change(page - 1)}>上一页</button>
    <span>第 {page} 页</span>
    <button type="button" className="button secondary small" disabled={!next || locked || page === 10000} onClick={() => change(page + 1)}>下一页</button>
  </nav>;
}
