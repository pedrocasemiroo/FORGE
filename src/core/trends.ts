import type { ISODate } from './types';
import { addDays, diffDays } from './dates';
import { round } from './units';

export interface Point {
  date: ISODate;
  value: number;
}

/** Um valor por dia (média do dia quando há várias medições). */
export function dailyMeans(points: Point[]): Point[] {
  const map = new Map<string, number[]>();
  for (const p of points) map.set(p.date, [...(map.get(p.date) ?? []), p.value]);
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, v]) => ({ date, value: v.reduce((a, b) => a + b, 0) / v.length }));
}

/** Média móvel por janela de calendário (dias), usando apenas medições existentes. */
export function movingAverage(points: Point[], windowDays = 7): Point[] {
  const d = dailyMeans(points);
  return d.map((p) => {
    const from = addDays(p.date, -(windowDays - 1));
    const win = d.filter((q) => q.date >= from && q.date <= p.date);
    return { date: p.date, value: round(win.reduce((a, b) => a + b.value, 0) / win.length, 2) };
  });
}

/** Média exponencial (suaviza flutuações de água/sódio). alpha 0,1 ≈ 10% por medição. */
export function ema(points: Point[], alpha = 0.1): Point[] {
  const d = dailyMeans(points);
  let prev: number | null = null;
  return d.map((p) => {
    prev = prev == null ? p.value : prev + alpha * (p.value - prev);
    return { date: p.date, value: round(prev, 2) };
  });
}

export interface Regression {
  slopePerDay: number;
  intercept: number; // valor no dia 0 (primeira data)
  r2: number;
  n: number;
  spanDays: number;
  seSlope: number;
  origin: ISODate;
}

export function linearRegression(points: Point[]): Regression | null {
  const d = dailyMeans(points);
  if (d.length < 3) return null;
  const origin = d[0].date;
  const xs = d.map((p) => diffDays(p.date, origin));
  const ys = d.map((p) => p.value);
  const n = d.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
    syy += (ys[i] - my) ** 2;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const ssRes = ys.reduce((a, y, i) => a + (y - (intercept + slope * xs[i])) ** 2, 0);
  const r2 = syy === 0 ? 1 : 1 - ssRes / syy;
  const seSlope = n > 2 ? Math.sqrt(ssRes / (n - 2) / sxx) : Infinity;
  return { slopePerDay: slope, intercept, r2, n, spanDays: xs[xs.length - 1], seSlope, origin };
}

// valores críticos t (bicaudal 95%) para gl pequenos
const T95 = [12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.2, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.1, 2.09, 2.09];
export const t95 = (df: number) => (df <= 0 ? Infinity : df <= T95.length ? T95[df - 1] : 1.96 + 2.4 / df);

export interface Forecast {
  status: 'ok' | 'insuficiente';
  message: string;
  weeklyRate?: number; // unidade/semana (ponto central)
  weeklyRateLow?: number;
  weeklyRateHigh?: number;
  projection?: { date: ISODate; value: number; low: number; high: number }[];
  reachDate?: { target: number; earliest?: ISODate; central?: ISODate; latest?: ISODate } | null;
}

/**
 * Previsão com incerteza explícita. Exige ≥ 7 medições em ≥ 14 dias.
 * Usa os últimos 42 dias. Intervalo de 95% da inclinação; projeção máx. 28 dias.
 */
export function forecast(points: Point[], opts: { horizonDays?: number; target?: number; unit?: string; minPoints?: number; minSpan?: number } = {}): Forecast {
  const unit = opts.unit ?? 'kg';
  const all = dailyMeans(points);
  if (!all.length) return { status: 'insuficiente', message: 'Sem dados registrados ainda.' };
  const last = all[all.length - 1].date;
  const recent = all.filter((p) => p.date >= addDays(last, -41));
  const minPoints = opts.minPoints ?? 7;
  const minSpan = opts.minSpan ?? 14;
  const reg = linearRegression(recent);
  if (!reg || reg.n < minPoints || reg.spanDays < minSpan) {
    return { status: 'insuficiente', message: `Dados insuficientes para previsão: são necessárias ≥ ${minPoints} medições em ≥ ${minSpan} dias (há ${recent.length} em ${reg?.spanDays ?? 0} dias).` };
  }
  const t = t95(reg.n - 2);
  const rate = reg.slopePerDay * 7;
  const margin = t * reg.seSlope * 7;
  const horizon = Math.min(opts.horizonDays ?? 28, 28);
  const lastX = diffDays(last, reg.origin);
  const projection: NonNullable<Forecast['projection']> = [];
  for (let k = 7; k <= horizon; k += 7) {
    const x = lastX + k;
    const central = reg.intercept + reg.slopePerDay * x;
    const spread = t * reg.seSlope * (x - (lastX - reg.spanDays / 2));
    projection.push({ date: addDays(last, k), value: round(central, 1), low: round(central - Math.abs(spread), 1), high: round(central + Math.abs(spread), 1) });
  }
  let reachDate: Forecast['reachDate'] = null;
  if (opts.target != null) {
    const current = reg.intercept + reg.slopePerDay * lastX;
    const delta = opts.target - current;
    const days = (r: number) => (r !== 0 && Math.sign(r) === Math.sign(delta) ? Math.round(delta / r) : null);
    const c = days(reg.slopePerDay);
    const fast = days(reg.slopePerDay + Math.sign(delta) * t * reg.seSlope);
    const slow = days(reg.slopePerDay - Math.sign(delta) * t * reg.seSlope);
    reachDate = {
      target: opts.target,
      central: c != null && c <= 365 ? addDays(last, c) : undefined,
      earliest: fast != null && fast <= 365 ? addDays(last, fast) : undefined,
      latest: slow != null && slow <= 365 ? addDays(last, slow) : undefined,
    };
  }
  const sign = (v: number) => (v > 0 ? '+' : '');
  return {
    status: 'ok',
    weeklyRate: round(rate, 2),
    weeklyRateLow: round(rate - margin, 2),
    weeklyRateHigh: round(rate + margin, 2),
    projection,
    reachDate,
    message: `Tendência estimada: ${sign(rate)}${round(rate, 2)} ${unit}/semana (intervalo 95%: ${sign(rate - margin)}${round(rate - margin, 2)} a ${sign(rate + margin)}${round(rate + margin, 2)}), com base em ${reg.n} medições em ${reg.spanDays} dias. Estimativa, não garantia.`,
  };
}

/** Variação entre médias de 7 dias (semana atual vs anterior). Nunca usa pesagem isolada. */
export function weekOverWeek(points: Point[], end: ISODate): { current: number | null; previous: number | null; delta: number | null; nCurrent: number; nPrevious: number } {
  const d = dailyMeans(points);
  const cur = d.filter((p) => p.date > addDays(end, -7) && p.date <= end);
  const prev = d.filter((p) => p.date > addDays(end, -14) && p.date <= addDays(end, -7));
  const avg = (a: Point[]) => (a.length ? a.reduce((s, p) => s + p.value, 0) / a.length : null);
  const c = avg(cur);
  const p = avg(prev);
  return { current: c != null ? round(c, 2) : null, previous: p != null ? round(p, 2) : null, delta: c != null && p != null ? round(c - p, 2) : null, nCurrent: cur.length, nPrevious: prev.length };
}

export function mean(values: (number | null | undefined)[]): number | null {
  const v = values.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
