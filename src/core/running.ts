import type { RunInterval, RunSplit, RunWorkout, RunningSession } from './types';
import { round } from './units';

/**
 * Programa original de 8 semanas de caminhada/corrida progressiva.
 * Sessões 1 e 2 obrigatórias e leves; sessão 3 opcional conforme recuperação.
 * Intensidade guiada pelo TESTE DA FALA (conseguir falar frases completas).
 */
const WEEKS: { run: number; walk: number; reps: number }[] = [
  { run: 60, walk: 120, reps: 8 },
  { run: 90, walk: 120, reps: 7 },
  { run: 120, walk: 120, reps: 6 },
  { run: 180, walk: 90, reps: 5 },
  { run: 240, walk: 90, reps: 4 },
  { run: 360, walk: 120, reps: 3 },
  { run: 480, walk: 90, reps: 3 },
  { run: 720, walk: 120, reps: 2 },
];

export const RUN_WEEKS = WEEKS.length;

export function runWorkout(week: number, session: number): RunWorkout {
  const w = WEEKS[Math.min(Math.max(week, 1), WEEKS.length) - 1];
  const intervals: RunInterval[] = [{ kind: 'aquecimento', seconds: 300 }];
  for (let i = 0; i < w.reps; i++) {
    intervals.push({ kind: 'corrida', seconds: w.run });
    if (i < w.reps - 1) intervals.push({ kind: 'caminhada', seconds: w.walk });
  }
  intervals.push({ kind: 'desaquecimento', seconds: 300 });
  const fmt = (s: number) => (s % 60 ? `${Math.floor(s / 60)}min${s % 60}s` : `${s / 60} min`);
  return {
    week,
    session,
    optional: session === 3,
    title: `Semana ${week} · ${w.reps}× (${fmt(w.run)} trote leve / ${fmt(w.walk)} caminhada)`,
    intervals,
  };
}

export function totalSeconds(w: RunWorkout): number {
  return w.intervals.reduce((a, i) => a + i.seconds, 0);
}

export interface RunAdaptation {
  nextWeek: number;
  action: 'avancar' | 'repetir' | 'recuar';
  reason: string;
}

/**
 * Adapta a progressão: avança após 2 sessões concluídas com esforço ≤ 6 e teste da fala ok;
 * repete se esforço alto; recua uma semana se não concluiu ou houve sintomas.
 */
export function adaptRunPlan(currentWeek: number, recent: RunningSession[]): RunAdaptation {
  const weekSessions = recent.filter((s) => s.week === currentWeek);
  const symptoms = weekSessions.some((s) => (s.symptoms?.length ?? 0) > 0);
  if (symptoms) return { nextWeek: Math.max(1, currentWeek - 1), action: 'recuar', reason: 'Sintomas relatados: volte uma semana e procure avaliação profissional antes de retomar a progressão.' };
  const failed = weekSessions.filter((s) => !s.completedPlan || s.talkTest === 'nao-conseguia');
  if (failed.length >= 1 && weekSessions.length >= 1 && failed.length >= Math.ceil(weekSessions.length / 2))
    return { nextWeek: Math.max(1, currentWeek - (failed.length >= 2 ? 1 : 0)), action: failed.length >= 2 ? 'recuar' : 'repetir',
      reason: 'Sessão não concluída ou ritmo acima do teste da fala: reduzimos a dificuldade. Correr mais devagar é o caminho.' };
  const good = weekSessions.filter((s) => s.completedPlan && (s.effort ?? 10) <= 6 && s.talkTest !== 'nao-conseguia');
  if (good.length >= 2 && currentWeek < RUN_WEEKS) return { nextWeek: currentWeek + 1, action: 'avancar', reason: 'Duas sessões concluídas com esforço confortável: avançar para a próxima semana.' };
  const hard = weekSessions.filter((s) => (s.effort ?? 0) >= 8);
  if (hard.length) return { nextWeek: currentWeek, action: 'repetir', reason: 'Esforço alto: repetir a semana em ritmo mais leve.' };
  return { nextWeek: currentWeek, action: 'repetir', reason: weekSessions.length < 2 ? 'Complete as duas sessões leves da semana para avançar.' : 'Mantenha a semana atual.' };
}

/** Distância entre dois pontos (Haversine), em metros. */
export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export interface GpsPoint {
  lat: number;
  lon: number;
  ts: number;
  acc: number;
}

/**
 * Acumulador de rota com filtros: descarta precisão ruim (> 30 m) e saltos
 * implausíveis (> 8 m/s ≈ 29 km/h); ignora micro-ruído parado (< 2 m).
 */
export class RouteTracker {
  points: GpsPoint[] = [];
  distanceM = 0;
  splits: RunSplit[] = [];
  private lastSplitAt = 0; // segundos em movimento no último km
  constructor(private maxAcc = 30, private maxSpeed = 8) {}

  add(p: GpsPoint, movingSeconds: number): boolean {
    if (p.acc > this.maxAcc) return false;
    const last = this.points[this.points.length - 1];
    if (!last) {
      this.points.push(p);
      return true;
    }
    const d = haversine(last.lat, last.lon, p.lat, p.lon);
    const dt = (p.ts - last.ts) / 1000;
    if (dt <= 0) return false;
    if (d / dt > this.maxSpeed) return false;
    if (d < Math.max(2, p.acc / 4)) return false;
    const prevKm = Math.floor(this.distanceM / 1000);
    this.distanceM += d;
    this.points.push(p);
    const km = Math.floor(this.distanceM / 1000);
    if (km > prevKm) {
      this.splits.push({ km, seconds: round(movingSeconds - this.lastSplitAt) });
      this.lastSplitAt = movingSeconds;
    }
    return true;
  }
}

export function treadmillDistance(speedKmh: number, seconds: number): number {
  return round((speedKmh * 1000 * seconds) / 3600);
}

export const RUN_SAFETY = [
  'Interrompa imediatamente e procure atendimento se houver dor no peito, desmaio ou quase desmaio, palpitações importantes ou falta de ar anormal.',
  'Você usa Concerta (metilfenidato), que pode aumentar frequência cardíaca e pressão: converse com seu médico antes de treinos de alta intensidade e informe sintomas.',
  'Este plano é leve e progressivo; não substitui avaliação profissional. O FORGE não mede nem estima frequência cardíaca sem dispositivo.',
];

export const TALK_TEST_LABEL = {
  conversa: 'Conversava com frases completas (ideal)',
  'frases-curtas': 'Só frases curtas (um pouco acima)',
  'nao-conseguia': 'Não conseguia falar (intenso demais)',
} as const;
