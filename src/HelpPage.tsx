import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Search } from 'lucide-react';
import type { MeResponse } from '../shared/contracts';
import FirstUploadGuide from './FirstUploadGuide';
import HelpTopicPicker from './HelpTopicPicker';
import { helpGroups, helpTopics, helpVersion, searchHelp } from './help-content';
import './help.css';

export default function HelpPage({ me }: { me: MeResponse }) {
  const [params, setParams] = useSearchParams(), topicId = params.get('topic') || 'quick-start', query = params.get('q') || '';
  const topic = helpTopics.find(item => item.id === topicId), matches = searchHelp(query);
  const heading = useRef<HTMLHeadingElement>(null), previous = useRef(topicId);
  useEffect(() => { if (previous.current !== topicId && !query.trim()) heading.current?.focus(); previous.current = topicId; }, [topicId, query]);
  const destination = (id: string) => {
    const next = new URLSearchParams(); next.set('topic', id);
    const repo = params.get('repo'); if (repo && /^\d+$/.test(repo)) next.set('repo', repo);
    return `/help?${next}`;
  };
  const clearSearch = () => setParams(current => { const next = new URLSearchParams(current); next.delete('q'); return next; });
  const prose = topic ? (<ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{ a: ({ href, children }) => href?.startsWith('/help?topic=') ? <Link to={destination(new URLSearchParams(href.split('?')[1]).get('topic') || 'quick-start')}>{children}</Link> : href?.startsWith('/downloads/') ? <a href={href} download>{children}</a> : href?.startsWith('/') && !href.startsWith('//') ? <Link to={href}>{children}</Link> : <span>{children}</span>, table: ({ children }) => <div className="help-table-scroll" tabIndex={0} role="region" aria-label="帮助说明表格"><table>{children}</table></div> }}>{topic.body}</ReactMarkdown>) : null;
  return <div className="help-center">
    <header className="help-center-heading"><div><h1>帮助中心</h1><p>查操作步骤，或按提示排查问题。</p></div><small>适用 {helpVersion}</small></header>
    <label className="help-search"><Search size={18} aria-hidden="true" /><input type="search" aria-label="搜索帮助" placeholder="搜索上传、权限、冲突、结果待核对…" value={query} onChange={event => { const value = event.target.value; setParams(current => { const next = new URLSearchParams(current); if (value) next.set('q', value); else next.delete('q'); return next; }, { replace: true }); }} /></label>
    <p className="help-environment">{me.mode === 'demo' ? '当前：示例环境。上传只预览，真实 Git 提交与自动 PR 不开放。' : '当前：已连接代码服务。具体可用操作取决于环境配置与账号权限。'} <Link to={destination('environments')}>查看环境与功能限制</Link></p>
    <div className="help-layout">
      <nav className="help-catalog" aria-label="帮助主题目录"><p className="help-catalog-title">帮助目录</p>{helpGroups.map(group => <section key={group}><h2>{group}</h2>{helpTopics.filter(item => item.group === group).map(item => <Link key={item.id} to={destination(item.id)} aria-current={!query.trim() && topicId === item.id ? 'page' : undefined}>{item.title}</Link>)}</section>)}</nav>
      <HelpTopicPicker value={topicId} choose={id => setParams(new URLSearchParams(destination(id).split('?')[1]))} />
      <div className="help-main">
        {query.trim() ? <section className="help-results" aria-labelledby="help-results-title"><h2 id="help-results-title">搜索结果</h2><p role="status">找到 {matches.length} 篇帮助</p>{matches.length ? <ul>{matches.map(item => <li key={item.id}><Link to={destination(item.id)}>{item.title}</Link><p>{item.body.replace(/[#*`\[\]<>]/g, '').slice(0, 120)}…</p></li>)}</ul> : <p>没有找到匹配内容。试试“权限”“冲突”或“结果未知”，也可从主题目录查找。</p>}<button className="text-link" onClick={clearSearch}>清空帮助搜索</button></section>
        : topic ? <article className="help-article" aria-labelledby="help-topic-title"><header className="help-article-heading"><span>{topic.group}</span><h2 id="help-topic-title" ref={heading} tabIndex={-1}>{topic.title}</h2>{topic.id === 'quick-start' && <p>选定练习项目，按四步操作；每一步都可核对预期结果。</p>}</header><div className="help-prose">{topic.id === 'quick-start' ? <details className="help-quick-text"><summary>查看文字版步骤</summary>{prose}</details> : prose}</div>{topic.id === 'quick-start' && (me.user ? <FirstUploadGuide key={me.user.id} me={me} /> : <p className="help-environment">登录后可使用练习项目选择器与四步自查教程。<Link to="/">返回登录</Link></p>)}
          <footer className="help-article-footer"><p>仍未解决？<Link to={destination('feedback')}>查看反馈需要提供的信息</Link></p><Link to={me.user ? '/projects' : '/'}>{me.user ? '返回我的项目' : '返回登录'}</Link></footer>
        </article> : <section className="help-not-found"><h2 ref={heading} tabIndex={-1}>没有找到这个帮助主题</h2><p>链接可能已过期。使用搜索或返回首次上传教程。</p><Link to={destination('quick-start')}>打开首次上传教程</Link></section>}
      </div>
    </div>
  </div>;
}
