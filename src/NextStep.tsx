import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { CheckCircle2, X } from 'lucide-react';
import { useDisplayMode } from './DisplayMode';
import './next-step.css';
import { useOverlayMotion } from './useOverlayMotion';

type Action = { label: string; to: string } | { label: string; run: () => void };
type Step = { title: string; summary: string; next: string; primary: Action; secondary?: Action };
const Context = createContext<{ enabled: boolean; setEnabled: (value: boolean) => void; offer: (step: Step) => boolean; notice: string } | null>(null);

export function NextStepProvider({ userId, children }: { userId: number; children: ReactNode }) {
  const { mode } = useDisplayMode(), key = `luojia:next-step-guidance:${userId}`;
  const [enabled, change] = useState(() => { try { return localStorage.getItem(key) !== 'off'; } catch { return true; } });
  const [step, setStep] = useState<Step | null>(null), [notice, setNotice] = useState('');
  function setEnabled(value: boolean) { change(value); try { localStorage.setItem(key, value ? 'on' : 'off'); setNotice(''); } catch { setNotice('偏好已在本次会话生效，但浏览器未能保存，重新打开后可能需要再次设置。'); } }
  function offer(value: Step) { if (mode !== 'light' || !enabled) return false; setStep(value); return true; }
  return <Context.Provider value={{ enabled, setEnabled, offer, notice }}>{children}{step && <NextStepDialog key={step.title} step={step} dismiss={disable => { if (disable) setEnabled(false); setStep(null); }} />}</Context.Provider>;
}
export function useNextStep() { const value = useContext(Context); if (!value) throw Error('NextStepProvider is required'); return value; }
export function NextStepPreference() {
  const { enabled, setEnabled, notice } = useNextStep();
  return <div className="next-step-preference"><label><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />操作完成后显示下一步引导</label><small>用于轻量模式的项目创建和上传成功，不影响提交确认。</small>{notice && <p role="status">{notice}</p>}</div>;
}
function NextStepDialog({ step, dismiss }: { step: Step; dismiss: (disable: boolean) => void }) {
  const [disable, setDisable] = useState(false), titleId = useId(), nextId = useId();
  const [open, setOpen] = useState(true), motion = useOverlayMotion(open), outsidePress = useRef(false);
  const { setEnabled } = useNextStep();
  const dialog = useRef<HTMLElement>(null), close = useRef<HTMLButtonElement>(null), disableRef = useRef(false);
  disableRef.current = disable;
  useEffect(() => { if (!open && disableRef.current) setEnabled(false); }, [open]);
  useEffect(() => { if (!motion.present) dismiss(disableRef.current); }, [motion.present]);
  useEffect(() => {
    const background = document.getElementById('root'), wasInert = background?.inert;
    const previous = document.activeElement as HTMLElement | null, overflow = document.body.style.overflow;
    if (background) background.inert = true; document.body.style.overflow = 'hidden'; close.current?.focus();
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); return; }
      if (event.key !== 'Tab') return;
      const controls = Array.from(dialog.current?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled)') || []).filter(e => e.getClientRects().length);
      const first = controls[0], last = controls.at(-1); if (!first || !last) return;
      if (!dialog.current?.contains(document.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    const pop = () => dismiss(disableRef.current);
    document.addEventListener('keydown', handle); window.addEventListener('popstate', pop);
    return () => {
      if (background) background.inert = !!wasInert; document.body.style.overflow = overflow;
      document.removeEventListener('keydown', handle); window.removeEventListener('popstate', pop);
      if (previous?.isConnected && previous.getClientRects().length) previous.focus(); else document.querySelector<HTMLElement>('#main-content a, .display-mode-switch [aria-checked="true"]')?.focus();
    };
    // The dialog owns one completed event; checkbox changes must not reset focus.
  }, []);
  function action(value: Action, primary: boolean) {
    const className = `button ${primary ? 'primary' : 'secondary'}`;
    return 'to' in value ? <Link className={className} to={value.to} onClick={() => dismiss(disable)}>{value.label}</Link> : <button className={className} onClick={() => { dismiss(disable); value.run(); }}>{value.label}</button>;
  }
  return createPortal(<div className="next-step-overlay overlay-motion" data-state={motion.state} onPointerDown={event => { outsidePress.current = event.target === event.currentTarget; }} onClick={event => { if (event.target === event.currentTarget && outsidePress.current) setOpen(false); outsidePress.current = false; }}><section ref={dialog} className="next-step-dialog overlay-popup" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={nextId}><header><span className="next-step-success"><CheckCircle2 size={23} aria-hidden="true" />操作已完成</span><button ref={close} className="icon-button" aria-label="关闭下一步引导" onClick={() => setOpen(false)}><X size={18} /></button></header><h2 id={titleId}>{step.title}</h2><p className="next-step-summary">{step.summary}</p><div className="next-step-destination" id={nextId}><strong>接下来</strong><p>{step.next}</p></div><div className="next-step-actions">{action(step.primary, true)}{step.secondary && action(step.secondary, false)}</div><footer><label><input type="checkbox" checked={disable} onChange={event => setDisable(event.target.checked)} />以后不再弹出此界面</label><button className="text-link" onClick={() => setOpen(false)}>稍后再说</button></footer><small>可在“界面设置”或使用教程中重新开启操作引导。</small></section></div>, document.body);
}
