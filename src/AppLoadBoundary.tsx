import { Component, type ReactNode } from 'react';

export class AppLoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="page-pending">
      <h1>页面未加载完成</h1><p role="alert">请重新加载，或直接查看登录与使用帮助。</p>
      <div className="page-load-actions"><a href={window.location.href}>重新加载</a><a href="/help?topic=access">登录与使用帮助</a></div>
    </main>;
  }
}
