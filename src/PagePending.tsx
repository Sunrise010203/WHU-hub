import { useEffect, useState } from 'react';

export function PagePending() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 8000);
    return () => window.clearTimeout(timer);
  }, []);
  return <section className="page-pending" aria-label="页面加载状态">
    <p role="status">{slow ? '页面加载较慢。可以重试，或先查看帮助。' : '正在加载页面…'}</p>
    {slow ? <div className="page-load-actions"><a href={window.location.href}>重新加载</a><a href="/help?topic=access">登录与使用帮助</a></div>
      : <div className="page-skeleton" aria-hidden="true"><i /><i /><i /><i /></div>}
  </section>;
}
