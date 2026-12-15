import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { fmt, parseNumber } from '../core/units';
import { haptic } from '../services/device';

// ---------------------------------------------------------------- ícones (SVG originais, traço)
const paths: Record<string, string> = {
  hoje: 'M3 12h4l3-8 4 16 3-8h4',
  nutricao: 'M7 3v8a3 3 0 0 0 6 0V3M10 3v18M17 3c-1.7 1.2-2.5 3.5-2.5 6.5 0 2 1 3.5 2.5 3.5V21',
  treino: 'M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12',
  evolucao: 'M4 19V5M4 19h16M8 15l3-4 3 2 5-6',
  perfil: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4.5-6 8-6s7 2 8 6',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  chevron: 'M9 6l6 6-6 6',
  back: 'M15 6l-6 6 6 6',
  spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  water: 'M12 3s-6 7-6 11a6 6 0 0 0 12 0c0-4-6-11-6-11z',
  run: 'M13 5a2 2 0 1 0 0-.01M9 21l2-6 3 2v5M7 12l3-4 4 1 2 3h3M10 8l-1 5',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  barcode: 'M4 6v12M7 6v12M10 6v12M14 6v12M17 6v12M20 6v12',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 4h4v16H7zM13 4h4v16h-4z',
  stop: 'M6 6h12v12H6z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  share: 'M12 3v12M7 8l5-5 5 5M5 13v7h14v-7',
  download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  bell: 'M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4',
  moon: 'M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z',
  sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 1v3M12 20v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M1 12h3M20 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
  cart: 'M3 4h2l2.4 11h10.2L20 8H7M9 20a1 1 0 1 0 0-.01M17 20a1 1 0 1 0 0-.01',
  pill: 'M10.5 20.5a5 5 0 0 1-7-7l6-6a5 5 0 0 1 7 7zM8.5 8.5l7 7',
  heart: 'M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z',
  timer: 'M12 8v5l3 2M9 2h6M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16z',
  map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 11v6M12 7.5v.01',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
};

export function Icon({ name, size, label }: { name: keyof typeof paths | string; size?: string; label?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size ?? '1.25rem'} height={size ?? '1.25rem'} fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden={label ? undefined : 'true'} role={label ? 'img' : undefined} aria-label={label}>
      <path d={paths[name] ?? paths.info} />
    </svg>
  );
}

// ---------------------------------------------------------------- primitivos
export function Card(props: { children: ComponentChildren; class?: string; onClick?: () => void; title?: ComponentChildren; action?: ComponentChildren; label?: string }) {
  const cls = `card ${props.class ?? ''} ${props.onClick ? 'pressable' : ''}`;
  const inner = (
    <>
      {(props.title || props.action) && (
        <div class="card-title">
          {props.title && (typeof props.title === 'string' ? <h3>{props.title}</h3> : props.title)}
          {props.action}
        </div>
      )}
      {props.children}
    </>
  );
  return props.onClick ? (
    <div class={cls} role="button" tabIndex={0} aria-label={props.label} onClick={props.onClick} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && props.onClick!()}>
      {inner}
    </div>
  ) : (
    <section class={cls} aria-label={props.label}>
      {inner}
    </section>
  );
}

export function Button(props: JSX.HTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'danger' | 'ghost'; small?: boolean; block?: boolean; icon?: string; busy?: boolean; disabled?: boolean; type?: 'button' | 'submit' }) {
  const { variant, small, block, icon, busy, disabled, type, children, class: cls, onClick, ...rest } = props;
  return (
    <button
      type={type ?? 'button'}
      class={`btn ${variant ?? ''} ${small ? 'small' : ''} ${block ? 'block' : ''} ${cls ?? ''}`}
      {...rest}
      disabled={busy || disabled}
      aria-busy={busy || undefined}
      onClick={(e) => {
        haptic(8);
        (onClick as any)?.(e);
      }}
    >
      {busy ? <span class="spinner" /> : icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

export function Bar({ value, max, color, label }: { value: number; max: number; color?: string; label?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div class="bar" role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value)} aria-label={label}>
      <i style={{ width: `${pct}%`, background: value > max * 1.1 && color !== 'var(--water)' ? 'var(--orange)' : color }} />
    </div>
  );
}

export function Ring({ value, max, size = 120, stroke = 11, color = 'var(--lime)', children, label }: { value: number; max: number; size?: number; stroke?: number; color?: string; children?: ComponentChildren; label?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  const over = max > 0 && value > max * 1.08;
  return (
    <div class="ring-wrap" style={{ width: `${size}px`, height: `${size}px` }} role="img" aria-label={label ?? `${Math.round(value)} de ${Math.round(max)}`}>
      <svg class="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--card-2)" stroke-width={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={over ? 'var(--orange)' : color} stroke-width={stroke} stroke-linecap="round" stroke-dasharray={c} stroke-dashoffset={c * (1 - pct)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div class="ring-center">{children}</div>
    </div>
  );
}

export function Kpi({ label, value, hint, color }: { label: string; value: ComponentChildren; hint?: ComponentChildren; color?: string }) {
  return (
    <div class="kpi">
      <span class="label">{label}</span>
      <span class="value" style={color ? { color } : undefined}>{value}</span>
      {hint && <span class="hint">{hint}</span>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ComponentChildren; hint?: string }) {
  return (
    <label class="field">
      <span>{label}</span>
      {children}
      {hint && <small class="faint tiny">{hint}</small>}
    </label>
  );
}

export function NumberInput({ value, onChange, step, min, max, placeholder, big, label, suffix }: { value: number | null | undefined; onChange: (v: number | null) => void; step?: number; min?: number; max?: number; placeholder?: string; big?: boolean; label?: string; suffix?: string }) {
  const [text, setText] = useState(value == null ? '' : String(value).replace('.', ','));
  useEffect(() => {
    const parsed = parseNumber(text);
    if (parsed !== value) setText(value == null ? '' : String(value).replace('.', ','));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div class="row" style={{ gap: '0.4rem' }}>
      <input
        class={`input ${big ? 'big-num' : ''}`}
        inputMode="decimal"
        aria-label={label}
        placeholder={placeholder}
        value={text}
        step={step}
        min={min}
        max={max}
        onInput={(e) => {
          const t = (e.target as HTMLInputElement).value;
          setText(t);
          onChange(parseNumber(t));
        }}
      />
      {suffix && <span class="muted small">{suffix}</span>}
    </div>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label?: string }) {
  return (
    <div class="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button type="button" role="radio" aria-checked={o.value === value} class={o.value === value ? 'on' : ''} onClick={() => { haptic(6); onChange(o.value); }}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <span class="switch">
      <input type="checkbox" role="switch" checked={checked} aria-label={label} onChange={(e) => { haptic(6); onChange((e.target as HTMLInputElement).checked); }} />
      <span />
    </span>
  );
}

export function ToggleRow({ title, desc, checked, onChange }: { title: string; desc?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div class="list-row">
      <div class="grow">
        <div>{title}</div>
        {desc && <div class="meta">{desc}</div>}
      </div>
      <Toggle checked={checked} onChange={onChange} label={title} />
    </div>
  );
}

export function Scale({ value, onChange, label }: { value: number | null; onChange: (v: number) => void; label: string }) {
  return (
    <div class="scale" role="radiogroup" aria-label={label}>
      {Array.from({ length: 11 }, (_, i) => (
        <button type="button" role="radio" aria-checked={value === i} class={value === i ? 'on' : ''} onClick={() => { haptic(6); onChange(i); }}>
          {i}
        </button>
      ))}
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon?: string; title: string; text?: string; action?: ComponentChildren }) {
  return (
    <div class="empty">
      <div class="icon" aria-hidden="true">{icon ?? '✨'}</div>
      <div style={{ fontWeight: 700, color: 'var(--text)' }}>{title}</div>
      {text && <div class="small" style={{ marginTop: '0.25rem' }}>{text}</div>}
      {action && <div style={{ marginTop: '0.75rem' }}>{action}</div>}
    </div>
  );
}

export function Loading({ rows = 2 }: { rows?: number }) {
  return (
    <div class="col" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: rows }, () => <div class="skeleton" />)}
    </div>
  );
}

export function ErrorBox({ error, retry }: { error: string; retry?: () => void }) {
  return (
    <div class="card danger" role="alert">
      <div class="row between">
        <span>⚠️ {error}</span>
        {retry && <Button small onClick={retry}>Tentar de novo</Button>}
      </div>
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ComponentChildren; action?: ComponentChildren }) {
  return (
    <div class="section-title">
      <span>{children}</span>
      {action}
    </div>
  );
}

export function MacroRow({ label, value, goal, color, unit = 'g' }: { label: string; value: number; goal: number; color: string; unit?: string }) {
  return (
    <div class="macro">
      <span class="muted">{label}</span>
      <Bar value={value} max={goal} color={color} label={label} />
      <span class="num small">
        <b>{fmt(value)}</b>
        <span class="faint">/{fmt(goal)}{unit}</span>
      </span>
    </div>
  );
}

export function Row({ icon, title, meta, right, onClick }: { icon?: ComponentChildren; title: ComponentChildren; meta?: ComponentChildren; right?: ComponentChildren; onClick?: () => void }) {
  return (
    <div class={`list-row ${onClick ? 'clickable' : ''}`} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} onKeyDown={(e) => onClick && e.key === 'Enter' && onClick()}>
      {icon && <div class="avatar">{icon}</div>}
      <div class="grow">
        <div class="ellipsis">{title}</div>
        {meta && <div class="meta">{meta}</div>}
      </div>
      {right}
      {onClick && !right && <span class="faint"><Icon name="chevron" /></span>}
    </div>
  );
}

export function Header({ title, sub, right, back }: { title: ComponentChildren; sub?: ComponentChildren; right?: ComponentChildren; back?: string }) {
  return (
    <header class="header">
      <div class="grow">
        {back && (
          <a href={`#/${back}`} class="small" style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.2rem', marginBottom: '0.3rem' }}>
            <Icon name="back" size="1rem" /> Voltar
          </a>
        )}
        <h1>{title}</h1>
        {sub && <div class="sub">{sub}</div>}
      </div>
      {right}
    </header>
  );
}

export function Tag({ kind }: { kind?: 'fato' | 'estimativa' | 'recomendacao' }) {
  if (!kind) return null;
  const label = { fato: 'Fato', estimativa: 'Estimativa', recomendacao: 'Recomendação' }[kind];
  const cls = { fato: 'blue', estimativa: 'orange', recomendacao: 'lime' }[kind];
  return <span class={`badge ${cls}`}>{label}</span>;
}
