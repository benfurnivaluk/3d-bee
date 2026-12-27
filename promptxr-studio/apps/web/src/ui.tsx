import { type ButtonHTMLAttributes, type ReactNode, useEffect, useId, useRef, useState } from 'react';

export function navigate(to: string): void { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')); scrollTo(0, 0); }
export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return <a href={to} className={className} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); navigate(to); }}>{children}</a>;
}

const PATHS: Record<string, string> = {
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', redo: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3', plus: 'M12 5v14M5 12h14', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6', eyeoff: 'M3 3l18 18M10 5.200A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.700M6 7a17 17 0 0 0-4 5s4 7 10 7c1.500 0 3-.4 4.200-1', lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  move: 'M12 3v18M3 12h18M12 3 9 6m3-3 3 3M12 21l-3-3m3 3 3-3M3 12l3-3m-3 3 3 3M21 12l-3-3m3 3-3 3', rotate: 'M20 12a8 8 0 1 1-3-6.200M20 3v5h-5', scale: 'M4 20h7v-7H4zM14 4h6v6M20 4l-8 8', close: 'M6 6l12 12M18 6 6 18', play: 'M7 4v16l13-8z', check: 'M4 12l6 6L20 6', back: 'M15 5l-7 7 7 7', focus: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', download: 'M12 4v11m0 0-5-5m5 5 5-5M4 20h16',
};
export const Icon = ({ name }: { name: string }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'plain' | 'quiet' | 'danger'; icon?: string; busy?: boolean };
export function Button({ kind = 'plain', icon, busy, children, className = '', ...rest }: ButtonProps) {
  return <button type="button" className={`button ${kind} ${className}`} aria-busy={busy || undefined} {...rest} disabled={rest.disabled || busy}>{icon && <Icon name={icon} />}{children}</button>;
}
export const IconButton = ({ icon, label, active, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string; active?: boolean }) => <button type="button" title={label} aria-label={label} aria-pressed={active} className={`iconbutton${active ? ' active' : ''}`} {...rest}><Icon name={icon} /></button>;

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'dialog wide' : 'dialog'} aria-labelledby={id} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose(); } }} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="dialogbody">
        <header><h2 id={id}>{title}</h2><IconButton icon="close" label="Close" onClick={onClose} /></header>
        {children}
      </div>
    </dialog>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
export function Select<T extends string>({ label, value, options, onChange, hint }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; hint?: ReactNode }) {
  return <Field label={label} hint={hint}><select value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>;
}
export const Check = ({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode }) => <label className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>{label}{hint && <small>{hint}</small>}</span></label>;

/** Keeps what is being typed until it is a usable number. */
export function NumberInput({ value, onChange, min = -Infinity, max = Infinity, step = 0.1, label }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label: string }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? String(Math.round(value * 1000) / 1000);
  const n = Number(shown), ok = shown.trim() !== '' && Number.isFinite(n) && n >= min && n <= max;
  return <input type="number" aria-label={label} title={label} step={step} min={Number.isFinite(min) ? min : undefined} max={Number.isFinite(max) ? max : undefined} value={shown} aria-invalid={!ok || undefined}
    onChange={(e) => { setText(e.target.value); const v = Number(e.target.value); if (e.target.value.trim() && Number.isFinite(v) && v >= min && v <= max) onChange(v); }} onBlur={() => setText(null)} onKeyDown={(e) => { if (e.key === 'Enter') setText(null); }} />;
}
export function Vector({ label, value, onChange, axes = ['X', 'Y', 'Z'], ...rest }: { label: string; value: readonly number[]; onChange: (v: [number, number, number]) => void; axes?: string[]; min?: number; max?: number; step?: number }) {
  return <fieldset className="vector"><legend>{label}</legend>{value.map((v, i) => <span key={i}><b aria-hidden="true">{axes[i]}</b><NumberInput {...rest} label={`${label} ${axes[i]}`} value={v} onChange={(n) => onChange(value.map((x, k) => (k === i ? n : x)) as [number, number, number])} /></span>)}</fieldset>;
}
export function Slider({ label, value, min, max, step = 0.05, onChange, format = (n) => String(Math.round(n * 100) / 100) }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (n: number) => string }) {
  return <label className="field slider"><span>{label}<output>{format(value)}</output></span><input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} /></label>;
}
export const Color = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => <label className="color"><input type="color" value={value} onChange={(e) => onChange(e.target.value)} /><span>{label}</span></label>;

export function TextField({ label, value, onChange, rows, max }: { label: string; value: string; onChange: (v: string) => void; rows?: number; max: number }) {
  const props = { value, maxLength: max, onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  return <Field label={label}>{rows ? <textarea rows={rows} {...props} /> : <input type="text" {...props} />}</Field>;
}
export const Progress = ({ value, label }: { value: number | null; label: string }) => <div className="progress" role="progressbar" aria-label={label} aria-valuenow={value === null ? undefined : Math.round(value * 100)}><i className={value === null ? 'moving' : ''} style={value === null ? undefined : { width: `${value * 100}%` }} /></div>;
export const Alert = ({ tone = 'error', children }: { tone?: 'error' | 'warning' | 'info' | 'success'; children: ReactNode }) => <div className={`alert ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>;

export const when = (ms: number): string => {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};
export const bytes = (n: number): string => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
