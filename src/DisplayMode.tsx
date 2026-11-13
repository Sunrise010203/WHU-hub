import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Sprout } from 'lucide-react';
import { SlidingSelection } from './Workspace';
import './display-mode.css';
import { useOverlayMotion } from './useOverlayMotion';

type Mode = 'light' | 'professional';
const Context = createContext<{ mode: Mode; setMode: (value: Mode) => void; userId: number; serviceMode: 'demo' | 'gitea' } | null>(null);
export function DisplayModeProvider({ userId, serviceMode, children }: { userId: number; serviceMode: 'demo' | 'gitea'; children: ReactNode }) {
  const key = `luojia:display-mode:${userId}`;
  const [mode, change] = useState<Mode>(() => { try { return localStorage.getItem(key) === 'professional' ? 'professional' : 'light'; } catch { return 'light'; } });
  const setMode = (value: Mode) => { change(value); try { localStorage.setItem(key, value); } catch {} };
  return <Context.Provider value={{ mode, setMode, userId, serviceMode }}>{children}</Context.Provider>;
}
export function useDisplayMode() {
  const value = useContext(Context);
  if (!value) throw Error('Display mode must be inside the signed-in workspace.');
  return value;
}
export function ModeSwitcher() {
  const { mode, setMode } = useDisplayMode();
  const track = useRef<HTMLDivElement>(null), terms = useRef<HTMLDetailsElement>(null);
  const [termsOpen, setTermsOpen] = useState(false), termsMotion = useOverlayMotion(termsOpen);
  useEffect(() => {
    const close = (event: PointerEvent) => { if (terms.current && !terms.current.contains(event.target as Node)) setTermsOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  return <div className="display-mode-controls">
    <div className="display-mode-switch" role="radiogroup" aria-label="界面模式" ref={track} onKeyDown={event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 'light' : event.key === 'End' ? 'professional' : mode === 'light' ? 'professional' : 'light';
      setMode(next); track.current?.querySelector<HTMLButtonElement>(`button[data-mode="${next}"]`)?.focus();
    }}>
      <SlidingSelection glass container={track} selectedKey={mode} selector="button[aria-checked='true']" />
      {([{ value: 'light', label: '轻量模式', Icon: Sprout }, { value: 'professional', label: '专业 Git', Icon: Keyboard }] as const).map(({ value, label, Icon }) => <button key={value} data-mode={value} type="button" role="radio" aria-checked={mode === value} tabIndex={mode === value ? 0 : -1} onClick={() => setMode(value)}><Icon size={14} aria-hidden="true" />{label}</button>)}
    </div>
    <details className="git-terms" ref={terms} open={termsMotion.present} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setTermsOpen(false); event.currentTarget.querySelector('summary')?.focus(); } }}><summary aria-label="Git 术语对照" aria-expanded={termsOpen} onClick={event => { event.preventDefault(); setTermsOpen(value => !value); }}><span className="terms-label-full">Git 术语对照</span><span className="terms-label-short">术语</span></summary><div className="git-terms-content workspace-glass elastic-popover overlay-motion" data-state={termsMotion.state} aria-hidden={!termsOpen} inert={!termsOpen} data-glass-surface="popover"><dl><dt>项目 / Repository</dt><dd>存放代码、文件和协作记录。</dd><dt>分支 / Branch</dt><dd>独立修改代码的一条工作线。</dd><dt>提交 / Commit</dt><dd>保存一次修改，SHA 是它的版本编号。</dd><dt>修改审核 / Pull Request</dt><dd>先讨论差异，再决定是否合并。</dd></dl><p>模式只改变展示；权限和项目数据保持一致。</p></div></details>
  </div>;
}
