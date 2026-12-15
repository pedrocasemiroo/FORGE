import type { ExerciseSet, ISODate, MuscleGroup, PlannedExercise, WorkoutDay, WorkoutPlan, WorkoutSession } from './types';
import { EXERCISE_MAP } from './exercises';
import { addDays, weekday, weekStart } from './dates';
import { round } from './units';

const P = (exerciseId: string, sets: number, repMin: number, repMax: number, restSec: number, targetRir = 2, note?: string): PlannedExercise => ({
  exerciseId, sets, repMin, repMax, restSec, targetRir, note,
});

/**
 * Plano para iniciante, 5 dias (seg–sex): Superiores A, Inferiores A, Complementar
 * (core, braços, panturrilhas e técnica), Superiores B, Inferiores B.
 * Cada grupo muscular recebe ~2 estímulos/semana, volume moderado (10–14 séries semanais
 * para grupos grandes), RIR 2–3, técnica primeiro.
 */
export function beginnerPlan(start: ISODate, weekdays: number[] = [1, 2, 3, 4, 5]): WorkoutPlan {
  const wd = [...weekdays].sort((a, b) => a - b);
  const pick = (i: number) => wd[i % wd.length];
  const days: WorkoutDay[] = [
    { key: 'A', weekday: pick(0), title: 'Superiores A', focus: 'Peito, costas, ombros, braços',
      exercises: [P('supino-maquina', 3, 8, 12, 120), P('puxada-frente', 3, 8, 12, 120), P('desenvolvimento-maquina', 2, 8, 12, 90), P('remada-maquina', 3, 10, 12, 90), P('elevacao-lateral', 2, 12, 15, 60), P('triceps-corda', 2, 10, 15, 60), P('rosca-direta', 2, 10, 15, 60)] },
    { key: 'B', weekday: pick(1), title: 'Inferiores A', focus: 'Quadríceps, glúteos, posterior, panturrilha',
      exercises: [P('leg-press', 3, 10, 12, 120), P('stiff-halteres', 3, 8, 12, 120), P('cadeira-extensora', 2, 12, 15, 75), P('mesa-flexora', 2, 10, 15, 75), P('panturrilha-em-pe', 3, 10, 15, 60), P('prancha', 2, 20, 40, 60, 2, 'segundos')] },
    { key: 'C', weekday: pick(2), title: 'Complementar + técnica', focus: 'Core, braços, ombro posterior, panturrilha; corrida leve opcional',
      exercises: [P('face-pull', 2, 12, 15, 60), P('rosca-martelo', 2, 10, 15, 60), P('triceps-frances', 2, 10, 15, 60), P('panturrilha-sentado', 2, 12, 15, 60), P('dead-bug', 2, 8, 12, 60, 2, 'por lado'), P('farmer-walk', 2, 20, 30, 90, 2, 'metros')] },
    { key: 'D', weekday: pick(3), title: 'Superiores B', focus: 'Costas, peito inclinado, ombros, braços',
      exercises: [P('puxada-neutra', 3, 8, 12, 120), P('supino-inclinado-halteres', 3, 8, 12, 120), P('remada-halter', 3, 8, 12, 90), P('desenvolvimento-halteres', 2, 8, 12, 90), P('elevacao-lateral-cabo', 2, 12, 15, 60), P('rosca-cabo', 2, 10, 15, 60), P('triceps-corda', 2, 10, 15, 60)] },
    { key: 'E', weekday: pick(4), title: 'Inferiores B', focus: 'Glúteos, posterior, quadríceps, core',
      exercises: [P('agachamento-goblet', 3, 8, 12, 120), P('elevacao-pelvica', 3, 8, 12, 120), P('afundo', 2, 8, 12, 90, 2, 'por perna'), P('mesa-flexora', 2, 10, 15, 75), P('panturrilha-em-pe', 3, 10, 15, 60), P('abdominal-cabo', 2, 10, 15, 60)] },
  ];
  return { id: 'plan-iniciante', name: 'FORGE Iniciante 5x (Superiores/Inferiores + Complementar)', days: days.slice(0, Math.max(1, wd.length)), active: true, startedOn: start };
}

export function dayForDate(plan: WorkoutPlan | undefined, date: ISODate): WorkoutDay | undefined {
  if (!plan) return undefined;
  const wd = weekday(date);
  return plan.days.find((d) => d.weekday === wd);
}

/** Estimativa de 1RM (Epley). Usada apenas para comparar tendência, não como teste máximo. */
export function e1rm(loadKg: number, reps: number): number {
  if (reps <= 0 || loadKg <= 0) return 0;
  return round(loadKg * (1 + Math.min(reps, 15) / 30), 1);
}

export function setVolume(sets: Pick<ExerciseSet, 'reps' | 'loadKg' | 'completed'>[]): number {
  return round(sets.filter((s) => s.completed).reduce((a, s) => a + s.reps * s.loadKg, 0));
}

export interface ProgressionAdvice {
  exerciseId: string;
  action: 'aumentar-carga' | 'aumentar-reps' | 'manter' | 'reduzir-carga' | 'substituir' | 'primeira-vez';
  nextLoadKg: number | null;
  nextReps: string;
  reason: string;
}

/**
 * Dupla progressão: ao completar todas as séries no topo da faixa com RIR ≥ alvo−1
 * e sem dor, aumenta a carga no incremento do exercício. Dor/desconforto bloqueia progressão.
 */
export function progression(planned: PlannedExercise, lastSets: ExerciseSet[], recovery: RecoveryState = { level: 'ok', reasons: [] }): ProgressionAdvice {
  const ex = EXERCISE_MAP.get(planned.exerciseId);
  const inc = ex?.loadIncrementKg ?? 2.5;
  const working = lastSets.filter((s) => s.completed);
  const range = `${planned.repMin}–${planned.repMax}`;
  if (!working.length) {
    return { exerciseId: planned.exerciseId, action: 'primeira-vez', nextLoadKg: null, nextReps: range, reason: 'Primeira vez: escolha uma carga que deixe 2–3 repetições em reserva com técnica perfeita.' };
  }
  const load = Math.max(...working.map((s) => s.loadKg));
  if (working.some((s) => s.pain)) {
    return { exerciseId: planned.exerciseId, action: 'substituir', nextLoadKg: round(load * 0.8, 1), nextReps: range,
      reason: 'Desconforto relatado: não progredir. Reduza a carga ~20% ou use uma substituição; se a dor persistir, procure avaliação profissional.' };
  }
  if (recovery.level === 'baixa') {
    return { exerciseId: planned.exerciseId, action: 'manter', nextLoadKg: load, nextReps: range, reason: `Recuperação baixa (${recovery.reasons.join(', ')}): manter carga, sem aumentar intensidade.` };
  }
  const atLoad = working.filter((s) => s.loadKg === load);
  const allTop = atLoad.length >= planned.sets && atLoad.every((s) => s.reps >= planned.repMax);
  const rirOk = atLoad.every((s) => s.rir == null || s.rir >= Math.max(0, planned.targetRir - 1));
  const belowMin = atLoad.filter((s) => s.reps < planned.repMin).length;
  const veryHard = atLoad.some((s) => (s.rir != null && s.rir === 0) || (s.rpe != null && s.rpe >= 9.5));

  if (allTop && rirOk) {
    if (inc === 0) return { exerciseId: planned.exerciseId, action: 'aumentar-reps', nextLoadKg: 0, nextReps: `${planned.repMax}+`, reason: 'Topo da faixa atingido: aumente a dificuldade (mais tempo/inclinação menor).' };
    return { exerciseId: planned.exerciseId, action: 'aumentar-carga', nextLoadKg: round(load + inc, 2), nextReps: `${planned.repMin}–${planned.repMax}`,
      reason: `Todas as séries no topo (${planned.repMax}) com reserva adequada: +${inc} kg.` };
  }
  if (belowMin >= 2 && veryHard) {
    return { exerciseId: planned.exerciseId, action: 'reduzir-carga', nextLoadKg: round(Math.max(0, load - inc), 2), nextReps: range,
      reason: 'Abaixo da faixa e muito próximo da falha: reduza a carga para manter técnica e RIR alvo.' };
  }
  return { exerciseId: planned.exerciseId, action: 'aumentar-reps', nextLoadKg: load, nextReps: range, reason: `Mantenha ${load} kg e tente +1 repetição por série até ${planned.repMax}.` };
}

export interface RecoveryState {
  level: 'ok' | 'moderada' | 'baixa';
  reasons: string[];
}

/** Recuperação a partir de AUTORRELATO e dados reais (sem inventar HRV/VO2). */
export function recoveryState(input: { sleepHours?: number | null; energy?: number | null; soreness?: number | null; stress?: number | null; painReported?: boolean; recentRpe?: number | null }): RecoveryState {
  const reasons: string[] = [];
  let points = 0;
  if (input.sleepHours != null && input.sleepHours < 6) { points += 2; reasons.push('sono < 6 h'); }
  else if (input.sleepHours != null && input.sleepHours < 7) { points += 1; reasons.push('sono < 7 h'); }
  if (input.energy != null && input.energy <= 3) { points += 2; reasons.push('energia baixa'); }
  else if (input.energy != null && input.energy <= 5) { points += 1; reasons.push('energia moderada'); }
  if (input.soreness != null && input.soreness >= 7) { points += 2; reasons.push('dor muscular alta'); }
  if (input.stress != null && input.stress >= 8) { points += 1; reasons.push('estresse alto'); }
  if (input.recentRpe != null && input.recentRpe >= 9) { points += 1; reasons.push('esforço recente muito alto'); }
  if (input.painReported) { points += 3; reasons.push('dor/desconforto relatado'); }
  const level = points >= 3 ? 'baixa' : points >= 1 ? 'moderada' : 'ok';
  return { level, reasons };
}

/** Estagnação: sem melhora de e1RM nas últimas N sessões do exercício. */
export function detectStagnation(history: { date: ISODate; best: number }[], sessions = 3): boolean {
  if (history.length < sessions + 1) return false;
  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date));
  const before = Math.max(...sorted.slice(0, -sessions).map((h) => h.best));
  const recent = Math.max(...sorted.slice(-sessions).map((h) => h.best));
  return recent <= before;
}

export function bestE1rmBySession(sets: ExerciseSet[], exerciseId: string): { date: ISODate; best: number }[] {
  const map = new Map<string, number>();
  for (const s of sets) {
    if (s.exerciseId !== exerciseId || !s.completed) continue;
    map.set(s.date, Math.max(map.get(s.date) ?? 0, e1rm(s.loadKg, s.reps)));
  }
  return [...map.entries()].map(([date, best]) => ({ date, best }));
}

/** Séries semanais por grupo muscular (primário = 1, secundário = 0,5). */
export function weeklyVolumeByMuscle(sets: ExerciseSet[]): Record<MuscleGroup, number> {
  const out = {} as Record<MuscleGroup, number>;
  for (const s of sets) {
    if (!s.completed) continue;
    const ex = EXERCISE_MAP.get(s.exerciseId);
    if (!ex) continue;
    for (const m of ex.primary) out[m] = (out[m] ?? 0) + 1;
    for (const m of ex.secondary) out[m] = (out[m] ?? 0) + 0.5;
  }
  return out;
}

export interface MissedWorkoutAdvice {
  missed: WorkoutDay[];
  suggestion: string;
  moveTo?: { dayKey: string; date: ISODate };
}

/**
 * Treinos perdidos na semana: sugere encaixar o mais importante no próximo dia livre
 * (sábado/domingo) sem empilhar mais de 2 dias seguidos e sem “dobrar” sessões.
 */
export function reorganizeMissed(plan: WorkoutPlan, sessions: WorkoutSession[], todayDate: ISODate): MissedWorkoutAdvice {
  const ws = weekStart(todayDate);
  const done = new Set(sessions.filter((s) => s.date >= ws && (s.status === 'concluido' || s.status === 'parcial')).map((s) => s.dayKey));
  const missed = plan.days.filter((d) => {
    const date = addDays(ws, (d.weekday + 6) % 7);
    return date < todayDate && date >= plan.startedOn && !done.has(d.key);
  });
  if (!missed.length) return { missed, suggestion: 'Nenhum treino perdido nesta semana.' };
  const used = new Set(plan.days.map((d) => d.weekday));
  let free: ISODate | undefined;
  for (let d = todayDate; d <= addDays(ws, 6); d = addDays(d, 1)) {
    if (!used.has(weekday(d))) {
      free = d;
      break;
    }
  }
  const priority = [...missed].sort((a, b) => b.exercises.length - a.exercises.length)[0];
  if (free) {
    return { missed, moveTo: { dayKey: priority.key, date: free },
      suggestion: `Você perdeu ${missed.map((m) => m.title).join(', ')}. Sugestão: fazer “${priority.title}” no próximo dia livre. Sem dobrar treinos no mesmo dia — os demais seguem na próxima semana.` };
  }
  return { missed, suggestion: `Você perdeu ${missed.map((m) => m.title).join(', ')}. Siga a programação normal; a consistência ao longo das semanas importa mais que repor tudo.` };
}

/** Deload: reduz séries ~40% mantendo cargas, por 1 semana. */
export function deloadDay(day: WorkoutDay): WorkoutDay {
  return { ...day, exercises: day.exercises.map((e) => ({ ...e, sets: Math.max(1, Math.round(e.sets * 0.6)), targetRir: Math.max(e.targetRir, 3) })) };
}

export function shouldDeload(input: { weeksTraining: number; avgRpeLastWeek: number | null; recovery: RecoveryState; stagnatedExercises: number }): { deload: boolean; reason: string } {
  if (input.recovery.level === 'baixa' && (input.avgRpeLastWeek ?? 0) >= 8.5)
    return { deload: true, reason: 'Esforço alto com recuperação baixa: semana com volume reduzido (~40% menos séries).' };
  if (input.stagnatedExercises >= 3 && input.weeksTraining >= 6)
    return { deload: true, reason: 'Estagnação em vários exercícios após 6+ semanas: uma semana mais leve costuma ajudar.' };
  return { deload: false, reason: 'Sem sinais de necessidade de redução de volume.' };
}
