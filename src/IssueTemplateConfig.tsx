import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight } from 'lucide-react';
import type { IssueTemplateConfig } from '../shared/issue-template-config';
import type { MeResponse, Repository } from '../shared/contracts';
import { API, request } from './api';
import { templateFeatureOff } from './issue-template-ui-api';

function canOpenContact(value: string) {
  if (typeof value !== 'string' || value.length > 2048 || !/^https?:\/\/[^/?#]+/i.test(value) ||
    /[\x00-\x20\x7f-\x9f\\]/.test(value) || /%(?:[01][a-f0-9]|7f|5c)/i.test(value) || /^https?:\/\/[^/?#]*@/i.test(value)) return false;
  try {
    const url = new URL(value);
    return !!url.hostname && (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
  } catch {
    return false;
  }
}

async function readConfig(repoId: number, signal: AbortSignal) {
  const data = await request<IssueTemplateConfig>(API + '/repos/' + repoId + '/issue-template-config', signal, { cache: 'no-store' });
  if (data?.complete !== true || data.nonAtomic !== true || typeof data.blankIssuesEnabled !== 'boolean' ||
    typeof data.revision !== 'string' || !/^[a-f0-9]{64}$/.test(data.revision) || !Array.isArray(data.contactLinks) || data.contactLinks.length > 20 ||
    data.contactLinks.some(link => !link || typeof link.name !== 'string' || !link.name.trim() || link.name.length > 256 ||
      typeof link.about !== 'string' || link.about.length > 2048 || !canOpenContact(link.url))) {
    throw Error('项目返回的模板设置不完整，请重新读取。');
  }
  return data;
}

export function useIssueTemplateConfig(me: MeResponse, repo: Repository, enabled: boolean) {
  const query = useQuery({
    queryKey: ['issue-template-config', me.user!.id, repo.id],
    queryFn: ({ signal }) => readConfig(repo.id, signal),
    enabled, retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const loading = enabled && (query.isPending || query.isFetching);
  const failure = enabled && query.error && !templateFeatureOff(query.error) ? query.error : undefined;
  return { loading, failure, data: query.isSuccess ? query.data : undefined, reload: query.refetch };
}

export function IssueTemplateConfigPanel({ config }: { config: ReturnType<typeof useIssueTemplateConfig> }) {
  const links = config.data?.contactLinks ?? [];
  return <>
    {config.loading && <p className="muted" role="status">正在读取项目的模板设置…</p>}
    {config.failure && <p className="inline-error" role="alert">{config.failure.message} <button type="button" className="text-link" onClick={() => void config.reload()}>重新读取模板设置</button></p>}
    {config.data?.blankIssuesEnabled === false && <p className="muted">此项目要求从模板开始填写问题。</p>}
    {links.length > 0 && <section className="issue-template-contacts" aria-label="项目联系入口">
      <h3>项目联系入口</h3>
      <ul>{links.map((link, index) => <li key={index}>
        <a href={link.url} target="_blank" rel="noopener noreferrer">{link.name} <ArrowUpRight size={14} aria-label="在新标签页打开" /></a>
        {link.about && <span>{link.about}</span>}
      </li>)}</ul>
    </section>}
  </>;
}
