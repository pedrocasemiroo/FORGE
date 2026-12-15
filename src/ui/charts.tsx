import type { Point } from '../core/trends';
import { formatShortDate, parseISODate } from '../core/dates';
import { fmt } from '../core/units';

export interface Series {
  points: Point[];
  color: string;
  label: string;
  dashed?: boolean;
  dots?: boolean;
  width?: number;
}

/** Gráfico de linhas SVG com faixa de incerteza opcional e linha de meta. */
export function LineChart({ series, band, goal, height = 170, unit = '', decimals = 1, ariaLabel }: { series: Series[]; band?: { date: string; low: number; high: number }[]; goal?: { value: number; label: string }; height?: number; unit?: string; decimals?: number; ariaLabel: string }) {
  const all = series.flatMap((s) => s.points);
  if (all.length < 2 && !band?.length) return <div class="notice">Registre pelo menos dois valores para ver o gráfico.</div>;
  const W = 340;
  const H = height;
  const pad = { l: 34, r: 8, t: 10, b: 20 };
  const dates = [...all.map((p) => p.date), ...(band ?? []).map((b) => b.date)].sort();
  const t0 = parseISODate(dates[0]).getTime();
  const t1 = parseISODate(dates[dates.length - 1]).getTime();
  const vals = [...all.map((p) => p.value), ...(band ?? []).flatMap((b) => [b.low, b.high]), ...(goal ? [goal.value] : [])];
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  if (max - min < 1e-6) { min -= 1; max += 1; }
  const padV = (max - min) * 0.1;
  min -= padV; max += padV;
  const x = (d: string) => pad.l + ((parseISODate(d).getTime() - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b);
  const ticks = 4;
  const yTicks = Array.from({ length: ticks + 1 }, (_, i) => min + ((max - min) * i) / ticks);
  const path = (pts: Point[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const last = series[0]?.points.at(-1);
  return (
    <figure style={{ margin: 0 }}>
      <svg class="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
        {yTicks.map((v) => (
          <g>
            <line class="grid" x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke-dasharray="2 4" />
            <text x={pad.l - 4} y={y(v) + 3} text-anchor="end">{fmt(v, decimals)}</text>
          </g>
        ))}
        <text x={pad.l} y={H - 4}>{formatShortDate(dates[0])}</text>
        <text x={W - pad.r} y={H - 4} text-anchor="end">{formatShortDate(dates[dates.length - 1])}</text>
        {band && band.length > 0 && (
          <path d={`${band.map((b, i) => `${i ? 'L' : 'M'}${x(b.date)},${y(b.high)}`).join(' ')} ${[...band].reverse().map((b) => `L${x(b.date)},${y(b.low)}`).join(' ')} Z`} fill="var(--orange)" opacity="0.15" />
        )}
        {goal && (
          <g>
            <line x1={pad.l} x2={W - pad.r} y1={y(goal.value)} y2={y(goal.value)} stroke="var(--lime)" stroke-dasharray="4 4" opacity="0.6" />
            <text x={W - pad.r} y={y(goal.value) - 4} text-anchor="end" style={{ fill: 'var(--lime)' }}>{goal.label}</text>
          </g>
        )}
        {series.map((s) => (
          <g>
            <path d={path(s.points)} fill="none" stroke={s.color} stroke-width={s.width ?? 2.2} stroke-dasharray={s.dashed ? '5 4' : undefined} stroke-linejoin="round" stroke-linecap="round" />
            {s.dots && s.points.map((p) => <circle cx={x(p.date)} cy={y(p.value)} r="2.4" fill={s.color} opacity="0.7" />)}
          </g>
        ))}
        {last && <circle cx={x(last.date)} cy={y(last.value)} r="4" fill={series[0].color} stroke="var(--card)" stroke-width="2" />}
      </svg>
      <figcaption class="legend">
        {series.map((s) => <span><i style={{ background: s.color }} />{s.label}</span>)}
        {band && band.length > 0 && <span><i style={{ background: 'var(--orange)', opacity: 0.4 }} />Faixa de incerteza (95%)</span>}
        {last && <span class="num">Último: {fmt(last.value, decimals)} {unit}</span>}
      </figcaption>
    </figure>
  );
}

/** Barras verticais simples (ex.: calorias por dia vs meta). */
export function BarChart({ points, goal, color = 'var(--lime)', height = 140, ariaLabel, decimals = 0 }: { points: Point[]; goal?: number; color?: string; height?: number; ariaLabel: string; decimals?: number }) {
  if (!points.length) return <div class="notice">Sem dados no período.</div>;
  const W = 340;
  const H = height;
  const pad = { l: 30, r: 4, t: 8, b: 18 };
  const max = Math.max(...points.map((p) => p.value), goal ?? 0) * 1.1 || 1;
  const bw = (W - pad.l - pad.r) / points.length;
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  return (
    <svg class="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ariaLabel}>
      <line class="grid" x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} />
      <text x={pad.l - 4} y={y(max / 1.1) + 3} text-anchor="end">{fmt(max / 1.1, decimals)}</text>
      {points.map((p, i) => {
        const h = y(0) - y(p.value);
        const over = goal != null && p.value > goal * 1.1;
        return (
          <g>
            <rect x={pad.l + i * bw + bw * 0.15} y={y(p.value)} width={bw * 0.7} height={Math.max(0, h)} rx="3" fill={over ? 'var(--orange)' : color} opacity={p.value ? 0.9 : 0.25}>
              <title>{`${formatShortDate(p.date)}: ${fmt(p.value, decimals)}`}</title>
            </rect>
            {(points.length <= 10 || i % Math.ceil(points.length / 7) === 0) && <text x={pad.l + i * bw + bw / 2} y={H - 4} text-anchor="middle">{formatShortDate(p.date).slice(0, 2)}</text>}
          </g>
        );
      })}
      {goal != null && <line x1={pad.l} x2={W - pad.r} y1={y(goal)} y2={y(goal)} stroke="var(--text-2)" stroke-dasharray="4 4" />}
    </svg>
  );
}

export function Sparkline({ values, color = 'var(--lime)', width = 90, height = 28 }: { values: number[]; color?: string; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * width).toFixed(1)},${(height - ((v - min) / span) * (height - 4) - 2).toFixed(1)}`).join(' ');
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path d={d} fill="none" stroke={color} stroke-width="2" stroke-linecap="round" />
    </svg>
  );
}

/** Desenho da rota a partir dos pontos de GPS (offline, sem mapa de terceiros). */
export function RouteMap({ points, height = 200 }: { points: [number, number, number, number][]; height?: number }) {
  if (points.length < 2) return <div class="notice">Rota sem pontos suficientes de GPS.</div>;
  const lats = points.map((p) => p[0]);
  const lons = points.map((p) => p[1]);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLon = Math.min(...lons), maxLon = Math.max(...lons);
  const k = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180));
  const spanX = (maxLon - minLon) * k || 1e-5;
  const spanY = maxLat - minLat || 1e-5;
  const W = 340;
  const scale = Math.min((W - 20) / spanX, (height - 20) / spanY);
  const ox = (W - spanX * scale) / 2;
  const oy = (height - spanY * scale) / 2;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${(ox + (p[1] - minLon) * k * scale).toFixed(1)},${(oy + (maxLat - p[0]) * scale).toFixed(1)}`).join(' ');
  const first = points[0];
  const last = points[points.length - 1];
  const px = (p: number[]) => ox + (p[1] - minLon) * k * scale;
  const py = (p: number[]) => oy + (maxLat - p[0]) * scale;
  return (
    <svg class="chart" viewBox={`0 0 ${W} ${height}`} role="img" aria-label="Traçado da rota" style={{ background: 'var(--card-2)', borderRadius: '0.8rem' }}>
      <path d={d} fill="none" stroke="var(--lime)" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round" />
      <circle cx={px(first)} cy={py(first)} r="5" fill="var(--blue)" />
      <circle cx={px(last)} cy={py(last)} r="5" fill="var(--red)" />
    </svg>
  );
}

/** Calendário de adesão (últimas semanas). */
export function AdherenceCalendar({ days }: { days: { date: string; value: number | null }[] }) {
  const color = (v: number | null) => (v == null ? 'var(--card-2)' : `color-mix(in srgb, var(--lime) ${Math.round(15 + v * 85)}%, var(--card-2))`);
  const first = days[0] ? parseISODate(days[0].date).getDay() : 0;
  const offset = (first + 6) % 7;
  return (
    <div>
      <div class="heat" aria-hidden="true">
        {['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((d) => <div style={{ background: 'transparent' }}>{d}</div>)}
      </div>
      <div class="heat" role="img" aria-label="Calendário de consistência">
        {Array.from({ length: offset }, () => <div style={{ background: 'transparent' }} />)}
        {days.map((d) => (
          <div title={`${formatShortDate(d.date)}: ${d.value == null ? 'sem dados' : Math.round(d.value * 100) + '%'}`} style={{ background: color(d.value), color: d.value != null && d.value > 0.6 ? 'var(--lime-ink)' : undefined }}>
            {parseISODate(d.date).getDate()}
          </div>
        ))}
      </div>
    </div>
  );
}
