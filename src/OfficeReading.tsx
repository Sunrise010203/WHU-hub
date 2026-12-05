import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { readOfficeText } from './document-types';
import { useDisplayMode } from './DisplayMode';
import type { OfficeKind } from './document-demo-store';

export default function OfficeReading({ repoId, commit, path, kind }: {
  repoId: string; commit: string; path: string; kind: OfficeKind;
}) {
  const { userId } = useDisplayMode();
  const [page, setPage] = useState(0);
  const preview = useQuery({
    queryKey: ['office-reading', userId, repoId, commit, path],
    queryFn: ({ signal }) => readOfficeText(repoId, path, commit, kind, signal),
    gcTime: 0,
    retry: false,
  });
  if (preview.isPending) return <p className="light-files-notice" role="status">正在读取文档文字…</p>;
  if (preview.isError) return <div className="light-files-notice">
    <p role="alert">{preview.error.message}</p>
    <button className="text-link" type="button" onClick={() => void preview.refetch()}>重试预览</button>
  </div>;

  const pages = preview.data;
  const shown = Math.min(page, Math.max(0, pages.length - 1));
  const lines = pages[shown] ?? [];
  return <section className="office-reading" aria-label="文档文字预览">
    <header><p className="ac-muted">文字预览 · 图片及排版可下载原件查看</p>
      {kind === 'slides' && pages.length > 1 && <nav aria-label="幻灯片预览翻页">
        <button type="button" className="icon-button" disabled={shown === 0} onClick={() => setPage(shown - 1)} aria-label="预览上一页"><ChevronLeft size={18} /></button>
        <span aria-live="polite">第 {shown + 1} / {pages.length} 页</span>
        <button type="button" className="icon-button" disabled={shown + 1 >= pages.length} onClick={() => setPage(shown + 1)} aria-label="预览下一页"><ChevronRight size={18} /></button>
      </nav>}
    </header>
    <article className="office-reading-paper" data-kind={kind}>
      {lines.some(line => line.trim()) ? lines.filter(line => line.trim()).map((line, index) =>
        kind === 'slides' && index === 0 ? <h3 key={index}>{line}</h3> : <p key={index}>{line}</p>)
        : <p className="ac-muted">这一页没有可预览的文字。可以下载原件查看。</p>}
    </article>
  </section>;
}
