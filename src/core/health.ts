import type { ISODate } from './types';
import { toISODate } from './dates';
import { round } from './units';

/**
 * Importação de dados do app Saúde (Apple Health) SEM HealthKit (PWA):
 *  1) Arquivo de exportação (Saúde > foto do perfil > Exportar todos os dados de saúde → export.zip)
 *  2) Atalho do iOS (app Atalhos) que lê amostras do Saúde e abre o FORGE com um payload JSON.
 * Deduplicação por chave estável (tipo + início + fim + valor + origem).
 */

export const HK_TYPES = {
  HKQuantityTypeIdentifierBodyMass: 'peso',
  HKQuantityTypeIdentifierStepCount: 'passos',
  HKQuantityTypeIdentifierDistanceWalkingRunning: 'distancia',
  HKQuantityTypeIdentifierActiveEnergyBurned: 'energiaAtiva',
  HKQuantityTypeIdentifierBasalEnergyBurned: 'energiaRepouso',
  HKQuantityTypeIdentifierRestingHeartRate: 'fcRepouso',
  HKQuantityTypeIdentifierDietaryWater: 'agua',
  HKCategoryTypeIdentifierSleepAnalysis: 'sono',
} as const;

export type HKKind = (typeof HK_TYPES)[keyof typeof HK_TYPES];

export interface HealthRecord {
  kind: HKKind;
  start: number;
  end: number;
  value: number; // unidade normalizada: kg, passos, m, kcal, bpm, ml, horas(sono)
  source: string;
  key: string;
}

const ATTR = /(\w+)="([^"]*)"/g;

function parseAppleDate(s: string): number {
  // "2024-01-15 07:32:10 -0300"
  const m = s.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})$/);
  if (!m) return Date.parse(s);
  return Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`);
}

function unitFactor(kind: HKKind, unit: string): number | null {
  switch (kind) {
    case 'peso': return unit === 'kg' ? 1 : unit === 'lb' ? 0.45359237 : unit === 'g' ? 0.001 : null;
    case 'distancia': return unit === 'km' ? 1000 : unit === 'm' ? 1 : unit === 'mi' ? 1609.344 : null;
    case 'energiaAtiva':
    case 'energiaRepouso': return unit === 'kcal' || unit === 'Cal' ? 1 : unit === 'kJ' ? 1 / 4.184 : null;
    case 'agua': return unit === 'mL' || unit === 'ml' ? 1 : unit === 'L' ? 1000 : unit === 'fl_oz_us' ? 29.5735 : null;
    case 'passos': return 1;
    case 'fcRepouso': return 1;
    default: return 1;
  }
}

/** Analisa uma linha `<Record .../>` do export.xml. Retorna null se não for de interesse. */
export function parseRecordLine(line: string): HealthRecord | null {
  const i = line.indexOf('<Record ');
  if (i < 0) return null;
  const attrs: Record<string, string> = {};
  for (const m of line.slice(i).matchAll(ATTR)) attrs[m[1]] = m[2];
  const kind = HK_TYPES[attrs.type as keyof typeof HK_TYPES];
  if (!kind) return null;
  const start = parseAppleDate(attrs.startDate);
  const end = parseAppleDate(attrs.endDate);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  let value: number;
  if (kind === 'sono') {
    // só conta "adormecido" (asleep*), não "na cama"
    if (!/Asleep/.test(attrs.value ?? '')) return null;
    value = (end - start) / 3_600_000;
  } else {
    const f = unitFactor(kind, attrs.unit ?? '');
    const v = Number(attrs.value);
    if (f == null || !Number.isFinite(v)) return null;
    value = v * f;
  }
  const source = (attrs.sourceName ?? 'desconhecida').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 40);
  return { kind, start, end, value, source, key: `${kind}|${start}|${end}|${round(value, 3)}|${source}` };
}

export interface DailyHealth {
  date: ISODate;
  steps?: number;
  distanceM?: number;
  activeKcal?: number;
  restingKcal?: number;
  restingHr?: number;
  waterMl?: number;
  sleepHours?: number;
  weights: { ts: number; kg: number; key: string }[];
}

/**
 * Agrega por dia. Para evitar duplicação entre iPhone e relógio, somatórios usam a
 * ORIGEM com maior total do dia (não a soma de origens), como aproximação da
 * priorização feita pelo app Saúde.
 */
export function aggregateDaily(records: HealthRecord[]): DailyHealth[] {
  const byDay = new Map<ISODate, DailyHealth>();
  const sums = new Map<string, Map<string, number>>(); // date|kind -> source -> total
  const hr = new Map<ISODate, number[]>();
  const seen = new Set<string>();
  const get = (d: ISODate) => {
    let x = byDay.get(d);
    if (!x) byDay.set(d, (x = { date: d, weights: [] }));
    return x;
  };
  for (const r of records) {
    if (seen.has(r.key)) continue;
    seen.add(r.key);
    const date = toISODate(new Date(r.kind === 'sono' ? r.end : r.start));
    const day = get(date);
    if (r.kind === 'peso') day.weights.push({ ts: r.start, kg: round(r.value, 2), key: r.key });
    else if (r.kind === 'fcRepouso') hr.set(date, [...(hr.get(date) ?? []), r.value]);
    else {
      const k = `${date}|${r.kind}`;
      const m = sums.get(k) ?? new Map<string, number>();
      m.set(r.source, (m.get(r.source) ?? 0) + r.value);
      sums.set(k, m);
    }
  }
  for (const [k, m] of sums) {
    const [date, kind] = k.split('|') as [ISODate, HKKind];
    const best = Math.max(...m.values());
    const day = get(date);
    if (kind === 'passos') day.steps = Math.round(best);
    if (kind === 'distancia') day.distanceM = Math.round(best);
    if (kind === 'energiaAtiva') day.activeKcal = Math.round(best);
    if (kind === 'energiaRepouso') day.restingKcal = Math.round(best);
    if (kind === 'agua') day.waterMl = Math.round(best);
    if (kind === 'sono') day.sleepHours = round(best, 2);
  }
  for (const [date, list] of hr) get(date).restingHr = Math.round(list.reduce((a, b) => a + b, 0) / list.length);
  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Leitor incremental de texto: alimente com pedaços, recebe registros por linha completa. */
export class RecordLineParser {
  private buf = '';
  records: HealthRecord[] = [];
  lines = 0;
  constructor(private since?: number) {}
  push(chunk: string): void {
    this.buf += chunk;
    let idx: number;
    while ((idx = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, idx);
      this.buf = this.buf.slice(idx + 1);
      this.lines++;
      if (line.includes('<Record ')) {
        const r = parseRecordLine(line);
        if (r && (this.since == null || r.start >= this.since)) this.records.push(r);
      }
    }
  }
  end(): void {
    if (this.buf) this.push('\n');
  }
}

/**
 * Payload do Atalho do iOS. Formato documentado em INSTALLATION.md:
 * { "v":1, "steps": {"2026-12-14": 8123}, "weight": [{"date":"2026-12-14","kg":79.4}],
 *   "sleep": {"2026-12-14": 7.5}, "activeKcal": {...}, "distanceM": {...}, "water": {...} }
 */
export interface ShortcutPayload {
  v: number;
  steps?: Record<string, number>;
  weight?: { date: string; kg: number; time?: string }[];
  sleep?: Record<string, number>;
  activeKcal?: Record<string, number>;
  distanceM?: Record<string, number>;
  water?: Record<string, number>;
  restingHr?: Record<string, number>;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function validateShortcutPayload(input: unknown): { ok: true; data: ShortcutPayload } | { ok: false; error: string } {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Payload vazio ou inválido.' };
  const p = input as Record<string, unknown>;
  const out: ShortcutPayload = { v: 1 };
  const numMap = (k: keyof ShortcutPayload, min: number, max: number) => {
    const v = p[k];
    if (v == null) return;
    if (typeof v !== 'object' || Array.isArray(v)) throw new Error(`Campo ${String(k)} inválido.`);
    const m: Record<string, number> = {};
    for (const [d, n] of Object.entries(v as Record<string, unknown>)) {
      const num = typeof n === 'string' ? Number(n.replace(',', '.')) : (n as number);
      if (!DATE_RE.test(d) || typeof num !== 'number' || !Number.isFinite(num) || num < min || num > max) throw new Error(`Valor inválido em ${String(k)} (${d}).`);
      m[d] = num;
    }
    (out as any)[k] = m;
  };
  try {
    numMap('steps', 0, 150000);
    numMap('sleep', 0, 24);
    numMap('activeKcal', 0, 10000);
    numMap('distanceM', 0, 200000);
    numMap('water', 0, 10000);
    numMap('restingHr', 25, 220);
    if (p.weight != null) {
      if (!Array.isArray(p.weight)) throw new Error('Campo weight inválido.');
      out.weight = p.weight.map((w: any) => {
        const kg = typeof w?.kg === 'string' ? Number(w.kg.replace(',', '.')) : w?.kg;
        if (!DATE_RE.test(w?.date) || !Number.isFinite(kg) || kg < 30 || kg > 300) throw new Error('Peso inválido no payload.');
        return { date: w.date, kg, time: typeof w.time === 'string' ? w.time : undefined };
      });
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  return { ok: true, data: out };
}

export function decodePayloadParam(param: string): unknown {
  try {
    const b64 = param.replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(escape(atob(b64)));
    return JSON.parse(json);
  } catch {
    try {
      return JSON.parse(decodeURIComponent(param));
    } catch {
      return null;
    }
  }
}
