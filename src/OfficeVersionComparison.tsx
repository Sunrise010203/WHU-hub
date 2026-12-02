import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { API } from './api';
import type { OfficeKind } from './document-demo-store';

// Exact matches anchor change groups after inserted paragraphs or slides.
function changes<T>(before: T[], after: T[], equal: (a: T, b: T) => boolean) {
  const lengths = Array.from({ length: before.length + 1 }, () => new Uint16Array(after.length + 1));
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      lengths[i][j] = equal(before[i], after[j]) ? lengths[i + 1][j + 1] + 1
        : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const groups: Array<{ before: T[]; after: T[]; from: number; to: number }> = [];
  let i = 0, j = 0, from = 0, to = 0;
  function finish() {
    if (from !== i || to !== j) groups.push({ before: before.slice(from, i), after: after.slice(to, j), from, to });
  }
  while (i < before.length && j < after.length) {
    if (equal(before[i], after[j])) { finish(); from = ++i; to = ++j; }
    else if (lengths[i + 1][j] >= lengths[i][j + 1]) i++;
    else j++;
  }
  i = before.length;
  j = after.length;
  finish();
  return groups;
}

function Content({ title, lines }: { title: string; lines: string[] }) {
  return <div><strong>{title}</strong>
    {lines.length ? lines.map((text, index) => <p key={index}>{text}</p>) : <p className="ac-muted">无对应文字</p>}
  </div>;
}

export default function OfficeVersionComparison({ repoId, userId, path, before, after, kind, firstLabel, secondLabel }: {
  repoId: number; userId: number; path: string; before: string; after: string; kind: OfficeKind; firstLabel: string; secondLabel: string;
}) {
  const comparison = useQuery({
    queryKey: ['office-version-compare', userId, repoId, path, before, after],
    gcTime: 0, retry: false,
    queryFn: async ({ signal }) => {
      const { officeText } = await import('./office-document');
      const load = async (commit: string) => {
        const response = await fetch(API + '/repos/' + repoId + '/office-preview?' + new URLSearchParams({ commit, path }), { signal });
        if (response.status === 401 || response.status === 404) throw Error('该文件在所选版本中不存在，或你已失去读取权限。');
        if (response.status === 413) throw Error('文件超过 8 MiB，请下载两个版本核对。');
        if (response.status === 415) throw Error('所选版本无法在线对比，请下载原件核对。');
        if (!response.ok) throw Error('暂时无法读取版本，请重试。');
        return officeText(await response.blob(), kind);
      };
      return Promise.all([load(before), load(after)]);
    },
  });
  const groups = useMemo(() => {
    if (!comparison.data) return [];
    const [oldPages, currentPages] = comparison.data;
    const sameText = (a: string, b: string) => a === b;
    if (kind === 'word') return changes(oldPages[0], currentPages[0], sameText).map(group => ({
      oldLabel: firstLabel, newLabel: secondLabel, ...group,
    }));
    const sameSlide = (a: string[], b: string[]) => a.length === b.length && a.every((text, n) => text === b[n]);
    return changes(oldPages, currentPages, sameSlide).flatMap(group =>
      Array.from({ length: Math.max(group.before.length, group.after.length) }, (_, index) => {
        const oldSlide = group.before[index], newSlide = group.after[index];
        const slideChanges = changes(oldSlide ?? [], newSlide ?? [], sameText);
        return {
          oldLabel: firstLabel + (oldSlide ? ' · 第 ' + (group.from + index + 1) + ' 页' : ' · 无对应页'),
          newLabel: secondLabel + (newSlide ? ' · 第 ' + (group.to + index + 1) + ' 页' : ' · 无对应页'),
          before: slideChanges.flatMap(change => change.before), after: slideChanges.flatMap(change => change.after),
        };
      }));
  }, [comparison.data, kind, firstLabel, secondLabel]);
  return <section className="ac-document-comparison" aria-label="文档版本对比">
    <h3>文字变化</h3>
    <p className="ac-muted">比较{kind === 'word' ? '正文段落' : '幻灯片文字'}。图片、表格和排版请查看原件。</p>
    {comparison.isPending ? <p role="status">正在读取两个版本…</p> : comparison.isError ?
      <p role="alert">{comparison.error.message} <button className="text-link" type="button" onClick={() => void comparison.refetch()}>重试</button></p> :
      groups.length ? <ol className="ac-document-differences">{groups.map((group, index) =>
        <li key={index}><Content title={group.oldLabel} lines={group.before} /><Content title={group.newLabel} lines={group.after} /></li>)}</ol> :
      <p role="status">两个版本的可对比文字相同。</p>}
  </section>;
}
