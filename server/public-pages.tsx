import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { findHelpTopics, parseHelpTopics } from '../shared/help-topics';

const access = '/help?topic=access';
const image = '/whu-identity/crest.png';
const description = '武汉大学师生的文档与代码协作空间。从课程报告到代码仓库，同一项目保留文件、版本和审核记录。';
const about = '珞珈代码';
let helpTopics: ReturnType<typeof parseHelpTopics> | undefined;
function topics() {
  return helpTopics ??= parseHelpTopics(readFileSync(new URL('../docs/help.md', import.meta.url), 'utf8'));
}

function PublicPage({ origin, canonical, title, synopsis = description, noIndex, children }: {
  origin: string; canonical: string; title: string; synopsis?: string; noIndex?: boolean; children: ReactNode;
}) {
  const href = new URL(canonical, origin).href;
  return '<!doctype html>' + renderToStaticMarkup(<html lang="zh-CN">
    <head>
      <meta charSet="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="theme-color" content="#002554" /><title>{title}</title>
      <meta name="description" content={synopsis} />
      {noIndex && <meta name="robots" content="noindex, follow" />}
      <link rel="canonical" href={href} /><link rel="icon" href={image} type="image/png" />
      <link rel="stylesheet" href="/public-surface.css" />
      <meta property="og:type" content="website" /><meta property="og:title" content={title} />
      <meta property="og:description" content={synopsis} /><meta property="og:url" content={href} />
      <meta property="og:image" content={new URL(image, origin).href} />
    </head>
    <body>
      <header className="public-header public-width">
        <a href="/" className="public-brand"><img src={image} width="38" height="38" alt="" /><span>珞珈代码 <small>LUOJIA CODE</small></span></a>
        <nav aria-label="公共导航"><a href="/help">帮助中心</a><a href={access}>账号登录帮助</a></nav>
      </header>
      <main className="public-width">{children}</main>
      <footer className="public-footer public-width"><span>珞珈代码 · 武汉大学师生协作空间</span><a href="/help?topic=feedback">问题反馈</a></footer>
    </body>
  </html>);
}

export function renderPublicLogin(origin: string, giteaUrl: string, interrupted: boolean) {
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(giteaUrl).hostname);
  return PublicPage({ origin, canonical: '/', title: about + ' · 武汉大学师生协作空间', children: <>
    <section className="public-landing">
      <div className="public-intro"><h1>在珞珈，<br />一起完成<em>你的项目。</em></h1>
        <p>从小组报告到代码项目，文件、版本和审核记录都留在同一个项目里。</p>
      </div>
      <section className="public-login-card" aria-labelledby="public-login-title">
        <h2 id="public-login-title">登录珞珈代码</h2>
        {interrupted && <p className="public-alert" role="alert">登录未完成，请重试。仍无法进入时，可查看账号登录帮助。</p>}
        <a className="public-primary" href="/auth/login">登录协作平台 <span aria-hidden="true">→</span></a>
        {local ? <p>请使用本机分配的测试账号。</p>
          : <p>首次使用请用本人 <strong>@whu.edu.cn</strong> 邮箱注册，按邮件提示激活。</p>}
        <div className="public-login-links">
          {!local && <a href={new URL('/user/sign_up', giteaUrl).href}>注册校内账号</a>}
          <a href={access}>登录与使用帮助</a>
        </div>
      </section>
    </section>
    <section className="public-overview" aria-label="协作方式">
      <div><h2>文档协作</h2><p>上传文件、核对版本变化、发起小组审核，适合课程报告和团队材料。</p><a href="/help?topic=light-upload">查看文件送审步骤</a></div>
      <div><h2>代码协作</h2><p>在分支上提交代码、对比版本、通过 PR 和 Issue 协作。</p><a href="/help?topic=professional-upload">查看代码提交步骤</a></div>
    </section>
    {!local && <section className="public-start"><h2>三步开始</h2><ol><li>使用校内邮箱注册</li><li>打开邮件激活账号</li><li>登录后创建或加入项目</li></ol></section>}
  </> });
}

export function renderPublicHelp(origin: string, requested: string | null, query: string | null) {
  const all = topics();
  const id = requested || 'quick-start';
  const topic = all.find(item => item.id === id);
  const search = (query || '').trim().slice(0, 160);
  const matches = search ? findHelpTopics(all, search) : [];
  const title = topic?.title || '帮助中心';
  const canonical = topic && topic.id !== 'quick-start' ? '/help?topic=' + topic.id : '/help';
  return {
    status: topic || search ? 200 : 404,
    body: PublicPage({ origin, canonical, title: (search ? '帮助搜索' : title) + ' · 珞珈代码', noIndex: !!search || !topic, children: <>
      <header className="public-help-heading"><h1>帮助中心</h1>
        <form role="search" action="/help"><label htmlFor="help-query">搜索帮助</label>
          <div><input id="help-query" name="q" type="search" defaultValue={search} maxLength={160} placeholder="例如：登录、权限、冲突" />
            <button type="submit">搜索</button></div>
        </form>
      </header>
      <form className="public-topic-form" action="/help">
        <label htmlFor="public-topic">帮助主题</label>
        <select id="public-topic" name="topic" defaultValue={id}>{[...new Set(all.map(item => item.group))].map(group =>
          <optgroup key={group} label={group}>{all.filter(item => item.group === group).map(item =>
            <option key={item.id} value={item.id}>{item.title}</option>)}</optgroup>)}</select>
        <button type="submit">打开</button>
      </form>
      <div className="public-help-layout">
        <nav className="public-help-nav" aria-label="帮助主题目录">{[...new Set(all.map(item => item.group))].map(group =>
          <section key={group}><h2>{group}</h2><ul>{all.filter(item => item.group === group).map(item =>
            <li key={item.id}><a href={'/help?topic=' + item.id} aria-current={!search && item.id === id ? 'page' : undefined}>{item.title}</a></li>)}</ul></section>)}</nav>
        <article className="public-help-article">
          {search ? <><h2>搜索结果</h2><p>找到 {matches.length} 篇帮助</p>
            {matches.length ? <ul>{matches.map(item => <li key={item.id}><a href={'/help?topic=' + item.id}>{item.title}</a></li>)}</ul>
              : <p>试试「权限」或「版本」，也可以从主题目录查找。</p>}</>
            : topic ? <><h2>{topic.title}</h2>
              <Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
                a: ({ href, children }) => href?.startsWith('/') && !href.startsWith('//') ? <a href={href} download={href.startsWith('/downloads/') || undefined}>{children}</a> : <span>{children}</span>,
                table: ({ children }) => <div className="public-table" tabIndex={0} role="region" aria-label="帮助说明表格"><table>{children}</table></div>,
              }}>{topic.body}</Markdown></>
              : <><h2>没有找到这个帮助主题</h2><p>请从主题目录重新选择。</p></>}
        </article>
      </div>
    </> }),
  };
}

export function renderPublicNotFound(origin: string) {
  return PublicPage({ origin, canonical: '/', title: '页面未找到 · 珞珈代码', noIndex: true, children:
    <section className="public-not-found"><h1>页面未找到</h1><p>请检查链接，或从首页继续。</p><a className="public-primary" href="/">返回首页</a></section> });
}

export function publicSitemap(origin: string) {
  const paths = ['/', '/help', ...topics().filter(topic => topic.id !== 'quick-start').map(topic => '/help?topic=' + topic.id)];
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    paths.map(path => '<url><loc>' + new URL(path, origin).href + '</loc></url>').join('') + '</urlset>\n';
}
