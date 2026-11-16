import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { useOverlayMotion } from './useOverlayMotion';

type Choice = { value: string; label: string; disabled?: boolean };
export function CompactSelect({ label, value, options, onChange, disabled = false, icon, className = '' }: {
  label: string; value: string; options: Choice[]; onChange(value: string): void;
  disabled?: boolean; icon?: ReactNode; className?: string;
}) {
  const id = useId(), trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false), [active, setActive] = useState(0);
  const [position, setPosition] = useState({ left: 0, top: 0, width: 180, maxHeight: 280, above: false });
  const motion = useOverlayMotion(open), search = useRef({ text: '', time: 0 });
  const chosen = options.find(option => option.value === value);
  const available = options.map((option, index) => option.disabled ? -1 : index).filter(index => index >= 0);
  const unavailable = disabled || available.length === 0;
  const close = () => setOpen(false);
  function expand(index?: number) {
    if (unavailable || trigger.current?.matches(':disabled')) return;
    const rect = trigger.current!.getBoundingClientRect(), width = Math.min(Math.max(rect.width, 176), innerWidth - 24);
    const below = innerHeight - rect.bottom - 12, above = rect.top - 12, flip = below < 190 && above > below;
    setPosition({ left: Math.min(Math.max(12, rect.left), innerWidth - width - 12), top: flip ? rect.top - 7 : rect.bottom + 7, width, maxHeight: Math.max(64, Math.min(300, flip ? above - 7 : below - 7)), above: flip });
    setActive(index ?? Math.max(available[0], options.findIndex(option => option.value === value && !option.disabled)));
    setOpen(true);
  }
  function commit(index = active) {
    const option = options[index];
    if (!disabled && option && !option.disabled) onChange(option.value);
    close();
  }
  useEffect(() => { if (unavailable) close(); }, [unavailable]);
  useEffect(() => {
    if (open && !available.includes(active) && available.length) setActive(available[0]);
  }, [open, active, options]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!trigger.current?.contains(event.target as Node) && !panel.current?.contains(event.target as Node)) close();
    };
    const reposition = (event: Event) => { if (!panel.current?.contains(event.target as Node)) close(); };
    document.addEventListener('pointerdown', outside); window.addEventListener('resize', close); window.addEventListener('scroll', reposition, true);
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('resize', close); window.removeEventListener('scroll', reposition, true); };
  }, [open]);
  useEffect(() => { if (open) panel.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }, [active, open]);
  return <span className={`compact-select ${className}`}>
    <button ref={trigger} type="button" className="compact-select-trigger" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={motion.present ? id : undefined} aria-activedescendant={open ? `${id}-${active}` : undefined} disabled={unavailable} onClick={() => open ? close() : expand()} onBlur={() => close()} onKeyDown={event => {
      if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key === 'Tab') { if (open) commit(); return; }
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open ? commit() : expand(); return; }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        if (!open) { expand(event.key === 'Home' ? available[0] : event.key === 'End' ? available.at(-1) : undefined); return; }
        const index = available.indexOf(active), next = event.key === 'Home' ? 0 : event.key === 'End' ? available.length - 1 : Math.max(0, Math.min(available.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
        setActive(available[next]); return;
      }
      if (event.key.length === 1 && !event.altKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault(); const now = performance.now();
        const text = (now - search.current.time < 600 ? search.current.text : '') + event.key.toLocaleLowerCase();
        search.current = { text, time: now };
        const match = available.find(index => options[index].label.toLocaleLowerCase().startsWith(text));
        if (match !== undefined) open ? setActive(match) : expand(match);
      }
    }}>{icon}<span className="compact-select-value">{chosen?.label || value || label}</span><ChevronDown size={14} className="select-chevron" aria-hidden="true" /></button>
    {motion.present && createPortal(<div ref={panel} id={id} className="compact-select-panel elastic-popover overlay-motion" data-state={motion.state} data-side={position.above ? 'top' : 'bottom'} role="listbox" aria-label={label} aria-hidden={!open} inert={!open} onPointerDown={event => event.stopPropagation()} style={{ left: position.left, top: position.above ? undefined : position.top, bottom: position.above ? innerHeight - position.top : undefined, width: position.width, maxHeight: position.maxHeight }}>
      {options.map((option, index) => <div key={option.value} id={`${id}-${index}`} role="option" aria-selected={value === option.value} aria-disabled={option.disabled || undefined} data-value={option.value} data-index={index} data-active={active === index} className="compact-select-option" onPointerDown={event => event.preventDefault()} onPointerMove={() => { if (!option.disabled) setActive(index); }} onClick={() => { if (!option.disabled) commit(index); }}><span>{option.label}</span>{value === option.value && <Check size={14} aria-hidden="true" />}</div>)}
    </div>, document.body)}
  </span>;
}
