import type { BodyMeasurement, DailySummary, ExerciseSet, ISODate, RunningSession, WeeklyReport } from './types';
import { addDays, formatShortDate } from './dates';
import { forecast, mean, type Point } from './trends';
import { e1rm } from './training';
import { EXERCISE_MAP } from './exercises';
import { fmt, formatPace, paceSecPerKm, round } from './units';

export interface PeriodData {
  start: ISODate;
  end: ISODate;
  summaries: DailySummary[];
  weights: Point[];
  measurements: BodyMeasurement[];
  sets: ExerciseSet[];
  runs: RunningSession[];
  targetWeight?: number;
}

export interface PeriodReport {
  kind: 'diario' | 'semanal' | 'mensal' | 'ciclo';
  title: string;
  facts: string[];
  estimates: string[];
  recommendations: string[];
  series: { weight: Point[]; kcal: Point[]; protein: Point[]; water: Point[]; adherence: Point[] };
  strength: { name: string; first: number; last: number; changePct: number }[];
  running: { sessions: number; distanceKm: number; bestPace: string; totalMin: number };
}

/** Variação de força: melhor e1RM do primeiro vs último registro de cada exercício no período. */
export function strengthChanges(sets: ExerciseSet[]): PeriodReport['strength'] {
  const byEx = new Map<string, { date: string; v: number }[]>();
  for (const s of sets.filter((x) => x.completed && x.loadKg > 0)) {
    byEx.set(s.exerciseId, [...(byEx.get(s.exerciseId) ?? []), { date: s.date, v: e1rm(s.loadKg, s.reps) }]);
  }
  const out: PeriodReport['strength'] = [];
  for (const [id, list] of byEx) {
    const dates = [...new Set(list.map((l) => l.date))].sort();
    if (dates.length < 2) continue;
    const best = (d: string) => Math.max(...list.filter((l) => l.date === d).map((l) => l.v));
    const first = best(dates[0]);
    const last = best(dates[dates.length - 1]);
    out.push({ name: EXERCISE_MAP.get(id)?.name ?? id, first, last, changePct: round(((last - first) / first) * 100, 1) });
  }
  return out.sort((a, b) => b.changePct - a.changePct);
}

export function averageStrengthChange(sets: ExerciseSet[]): number | null {
  const ch = strengthChanges(sets);
  return ch.length ? round(mean(ch.map((c) => c.changePct))!, 1) : null;
}

export function periodReport(kind: PeriodReport['kind'], d: PeriodData): PeriodReport {
  const S = d.summaries.filter((s) => s.date >= d.start && s.date <= d.end).sort((a, b) => a.date.localeCompare(b.date));
  const logged = S.filter((s) => s.mealsLogged > 0);
  const W = d.weights.filter((w) => w.date >= d.start && w.date <= d.end);
  const runs = d.runs.filter((r) => r.date >= d.start && r.date <= d.end);
  const sets = d.sets.filter((s) => s.date >= d.start && s.date <= d.end);
  const facts: string[] = [];
  const estimates: string[] = [];
  const recommendations: string[] = [];

  const titleMap = { diario: 'Relatório diário', semanal: 'Relatório semanal', mensal: 'Relatório mensal', ciclo: 'Relatório final do ciclo' };
  const title = `${titleMap[kind]} · ${formatShortDate(d.start)}${d.start !== d.end ? ` a ${formatShortDate(d.end)}` : ''}`;

  if (logged.length) {
    facts.push(`Média registrada: ${fmt(mean(logged.map((s) => s.kcal)))} kcal · P ${fmt(mean(logged.map((s) => s.protein)))} g · C ${fmt(mean(logged.map((s) => s.carbs)))} g · G ${fmt(mean(logged.map((s) => s.fat)))} g · fibras ${fmt(mean(logged.map((s) => s.fiber)))} g (${logged.length} dia(s) com registro).`);
  } else facts.push('Nenhuma refeição registrada no período.');
  facts.push(`Água média: ${fmt(mean(S.map((s) => s.waterMl)))} ml/dia.`);
  const workouts = S.filter((s) => s.workoutDone).length;
  const planned = S.filter((s) => s.workoutPlanned).length;
  facts.push(`Treinos de musculação: ${workouts}${planned ? ` de ${planned} planejados` : ''}.`);
  const distance = runs.reduce((a, r) => a + r.distanceM, 0);
  const totalSec = runs.reduce((a, r) => a + r.durationSec, 0);
  const paces = runs.map((r) => paceSecPerKm(r.distanceM, r.durationSec)).filter((p): p is number => p != null);
  if (runs.length) facts.push(`Corrida/caminhada: ${runs.length} sessão(ões), ${fmt(distance / 1000, 2)} km, ${fmt(totalSec / 60)} min.`);
  const hunger = mean(S.map((s) => s.hungerAvg));
  if (hunger != null) facts.push(`Fome média: ${fmt(hunger, 1)}/10.`);
  const sleep = mean(S.map((s) => s.sleepHours));
  if (sleep != null) facts.push(`Sono médio: ${fmt(sleep, 1)} h.`);
  const adherence = mean(S.map((s) => s.adherence));
  facts.push(`Consistência (média das metas do dia): ${fmt((adherence ?? 0) * 100)}%.`);

  if (W.length) {
    const sorted = [...W].sort((a, b) => a.date.localeCompare(b.date));
    facts.push(`Peso: ${fmt(sorted[0].value, 1)} → ${fmt(sorted[sorted.length - 1].value, 1)} kg (${W.length} pesagens; compare médias, não pesagens isoladas).`);
  }
  const ms = d.measurements.filter((m) => m.date >= d.start && m.date <= d.end).sort((a, b) => a.date.localeCompare(b.date));
  if (ms.length >= 2 && ms[0].waistCm && ms[ms.length - 1].waistCm) facts.push(`Cintura: ${fmt(ms[0].waistCm, 1)} → ${fmt(ms[ms.length - 1].waistCm!, 1)} cm.`);

  const strength = strengthChanges(sets);
  if (strength.length) facts.push(`Força estimada: ${strength.slice(0, 3).map((s) => `${s.name} ${s.changePct > 0 ? '+' : ''}${fmt(s.changePct, 1)}%`).join(' · ')}.`);

  if (kind !== 'diario') {
    const f = forecast(d.weights.filter((w) => w.date <= d.end), { target: d.targetWeight });
    estimates.push(f.message);
    if (f.status === 'ok' && f.reachDate?.central) estimates.push(`Se a tendência se mantiver, ${fmt(d.targetWeight!, 1)} kg seria alcançado por volta de ${formatShortDate(f.reachDate.central)} (faixa ${f.reachDate.earliest ? formatShortDate(f.reachDate.earliest) : '?'}–${f.reachDate.latest ? formatShortDate(f.reachDate.latest) : 'indeterminado'}). Não é garantia.`);
  }
  if ((adherence ?? 0) < 0.6) recommendations.push('Foque em 1–2 hábitos por vez (ex.: marmita + água) antes de ajustar metas.');
  if (logged.length && mean(logged.map((s) => s.protein))! < mean(S.map((s) => s.goalProtein))! * 0.8) recommendations.push('Proteína abaixo de 80% da meta: inclua uma fonte proteica no café e nos lanches.');
  if (sleep != null && sleep < 7) recommendations.push('Sono < 7 h: priorize o horário de dormir.');
  if (!recommendations.length) recommendations.push('Mantenha a rotina; consistência é o que gera resultado ao longo das semanas.');

  const P = (k: keyof DailySummary) => S.map((s) => ({ date: s.date, value: Number(s[k] ?? 0) }));
  return {
    kind, title, facts, estimates, recommendations,
    series: { weight: W, kcal: P('kcal'), protein: P('protein'), water: P('waterMl'), adherence: S.map((s) => ({ date: s.date, value: round(s.adherence * 100) })) },
    strength,
    running: { sessions: runs.length, distanceKm: round(distance / 1000, 2), bestPace: formatPace(paces.length ? Math.min(...paces) : null), totalMin: round(totalSec / 60) },
  };
}

export function reportToWeekly(r: PeriodReport, start: ISODate): WeeklyReport {
  return { id: `${r.kind}-${start}`, weekStart: start, generatedAt: Date.now(), kind: r.kind === 'ciclo' ? 'ciclo' : r.kind === 'mensal' ? 'mensal' : 'semanal', facts: r.facts, estimates: r.estimates, recommendations: r.recommendations, proposals: [], metrics: {} };
}

export function monthRange(date: ISODate): { start: ISODate; end: ISODate } {
  const [y, m] = date.split('-').map(Number);
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { start, end: addDays(next, -1) };
}

/** CSV com escape adequado (RFC 4180). */
export function toCSV(rows: Record<string, unknown>[], columns?: string[]): string {
  if (!rows.length) return '';
  const cols = columns ?? [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (v: unknown) => {
    if (v == null) return '';
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    // Neutraliza fórmulas ao abrir no Excel/Numbers
    const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
    return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}
