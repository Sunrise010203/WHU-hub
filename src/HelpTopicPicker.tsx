import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { helpGroups, helpTopics } from './help-content';
import { useOverlayMotion } from './useOverlayMotion';

export default function HelpTopicPicker({ value, choose }: { value: string; choose: (id: string) => void }) {
  const [open, setOpen] = useState(false), [position, setPosition] = useState({ side: 'bottom', height: 360, offset: 51 });
  const motion = useOverlayMotion(open);
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const id = useId(), current = helpTopics.find(topic => topic.id === value);
  const close = (restore = false) => { setOpen(false); if (restore) trigger.current?.focus(); };
  const expand = () => {
    const rect = trigger.current!.getBoundingClientRect(), below = innerHeight - rect.bottom - 12, above = rect.top - 12;
    const top = below < 180 && above > below;
    setPosition({ side: top ? 'top' : 'bottom', height: Math.max(80, Math.min(360, top ? above : below)), offset: rect.height + 7 });
    setOpen(true);
  };
  useEffect(() => {
    if (!open) return;
    (panel.current?.querySelector<HTMLElement>('[aria-checked="true"]') || panel.current?.querySelector<HTMLElement>('[role="menuitemradio"]'))?.focus();
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const resize = () => { setOpen(false); trigger.current?.focus(); };
    document.addEventListener('pointerdown', outside); window.addEventListener('resize', resize);
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('resize', resize); };
  }, [open]);
  return <div className="help-mobile-catalog" ref={root} onKeyDown={event => {
    if (event.key === 'Escape' && open) { event.preventDefault(); close(true); }
    if (event.key === 'Tab' && open) close(true);
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      if (!open) { expand(); return; }
      const items = Array.from(panel.current!.querySelectorAll<HTMLElement>('[role="menuitemradio"]'));
      const active = items.indexOf(document.activeElement as HTMLElement);
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[index]?.focus();
    }
  }}>
    <span className="help-picker-label">帮助主题</span>
    <button type="button" className="help-picker-trigger" ref={trigger} aria-label={current ? `选择帮助主题：${current.title}` : '选择帮助主题'} aria-haspopup="menu" aria-expanded={open} aria-controls={id} onClick={() => open ? close() : expand()}><span>{current?.title || '选择主题'}</span><ChevronDown size={16} aria-hidden="true" /></button>
    {motion.present && <div className="help-picker-panel workspace-glass elastic-popover overlay-motion" data-state={motion.state} aria-hidden={!open} inert={!open} data-glass-surface="popover" id={id} role="menu" aria-label="帮助主题选项" ref={panel} data-side={position.side} style={{ maxHeight: position.height, bottom: position.side === 'top' ? position.offset : undefined }}>
      {helpGroups.map(group => <div role="group" aria-label={group} key={group}><div className="help-picker-group">{group}</div>{helpTopics.filter(topic => topic.group === group).map(topic => <button type="button" key={topic.id} role="menuitemradio" aria-checked={value === topic.id} tabIndex={-1} onClick={() => { close(true); choose(topic.id); }}><span>{topic.title}</span>{value === topic.id && <Check size={15} aria-hidden="true" />}</button>)}</div>)}
    </div>}
  </div>;
}
