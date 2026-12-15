import { describe, expect, it } from 'vitest';
import { beginnerPlan, bestE1rmBySession, deloadDay, detectStagnation, e1rm, progression, recoveryState, reorganizeMissed, shouldDeload, weeklyVolumeByMuscle } from '../src/core/training';
import { EXERCISES, EXERCISE_MAP } from '../src/core/exercises';
import { adaptRunPlan, haversine, RouteTracker, runWorkout, totalSeconds, treadmillDistance, RUN_WEEKS } from '../src/core/running';
import type { ExerciseSet, RunningSession, WorkoutSession } from '../src/core/types';

const set = (p: Partial<ExerciseSet>): ExerciseSet => ({ id: Math.random() + '', sessionId: 's1', date: '2026-01-05', exerciseId: 'supino-maquina', setIndex: 0, reps: 10, loadKg: 40, rir: 2, pain: false, completed: true, ts: 0, ...p });

describe('plano de musculação', () => {
  const plan = beginnerPlan('2026-01-05');
  it('tem 5 dias seg–sex e cobre todos os grupos musculares', () => {
    expect(plan.days.map((d) => d.weekday)).toEqual([1, 2, 3, 4, 5]);
    const groups = new Set(plan.days.flatMap((d) => d.exercises.flatMap((e) => EXERCISE_MAP.get(e.exerciseId)!.primary)));
    for (const g of ['peito', 'costas', 'ombros', 'biceps', 'triceps', 'quadriceps', 'posterior', 'gluteos', 'panturrilha', 'abdomen']) expect(groups.has(g as any)).toBe(true);
  });
  it('todos os exercícios existem e têm substituições válidas', () => {
    for (const d of plan.days) for (const e of d.exercises) expect(EXERCISE_MAP.has(e.exerciseId)).toBe(true);
    for (const ex of EXERCISES) for (const s of ex.substitutions) expect(EXERCISE_MAP.has(s)).toBe(true);
  });
  it('deload reduz séries e aumenta RIR', () => {
    const d = deloadDay(plan.days[0]);
    expect(d.exercises[0].sets).toBeLessThan(plan.days[0].exercises[0].sets);
    expect(d.exercises[0].targetRir).toBeGreaterThanOrEqual(3);
  });
});

describe('progressão (dupla progressão)', () => {
  const planned = { exerciseId: 'supino-maquina', sets: 3, repMin: 8, repMax: 12, restSec: 120, targetRir: 2 };
  it('primeira vez', () => expect(progression(planned, []).action).toBe('primeira-vez'));
  it('aumenta carga quando todas as séries atingem o topo com reserva', () => {
    const a = progression(planned, [set({ reps: 12 }), set({ reps: 12 }), set({ reps: 12, rir: 1 })]);
    expect(a.action).toBe('aumentar-carga');
    expect(a.nextLoadKg).toBe(42.5);
  });
  it('não progride com dor', () => {
    const a = progression(planned, [set({ reps: 12 }), set({ reps: 12, pain: true }), set({ reps: 12 })]);
    expect(a.action).toBe('substituir');
    expect(a.nextLoadKg!).toBeLessThan(40);
  });
  it('não progride com recuperação baixa', () => {
    const a = progression(planned, [set({ reps: 12 }), set({ reps: 12 }), set({ reps: 12 })], { level: 'baixa', reasons: ['sono < 6 h'] });
    expect(a.action).toBe('manter');
  });
  it('reduz carga se abaixo da faixa e na falha', () => {
    const a = progression(planned, [set({ reps: 6, rir: 0 }), set({ reps: 5, rir: 0 }), set({ reps: 5, rir: 0 })]);
    expect(a.action).toBe('reduzir-carga');
  });
  it('caso intermediário: +1 repetição', () => expect(progression(planned, [set({ reps: 10 }), set({ reps: 9 }), set({ reps: 9 })]).action).toBe('aumentar-reps'));
});

describe('recuperação, estagnação e fadiga', () => {
  it('não inventa dados: sem entradas = ok', () => expect(recoveryState({}).level).toBe('ok'));
  it('sono curto + energia baixa = baixa', () => expect(recoveryState({ sleepHours: 5, energy: 3 }).level).toBe('baixa'));
  it('detecta estagnação', () => {
    expect(detectStagnation([{ date: '2026-01-01', best: 50 }, { date: '2026-01-08', best: 50 }, { date: '2026-01-15', best: 49 }, { date: '2026-01-22', best: 50 }])).toBe(true);
    expect(detectStagnation([{ date: '2026-01-01', best: 50 }, { date: '2026-01-08', best: 52 }, { date: '2026-01-15', best: 53 }, { date: '2026-01-22', best: 55 }])).toBe(false);
  });
  it('e1RM e volume por grupo', () => {
    expect(e1rm(100, 10)).toBe(133.3);
    const sets = [set({}), set({ setIndex: 1 })];
    expect(weeklyVolumeByMuscle(sets).peito).toBe(2);
    expect(bestE1rmBySession(sets, 'supino-maquina')[0].best).toBe(e1rm(40, 10));
  });
  it('deload com fadiga', () => expect(shouldDeload({ weeksTraining: 4, avgRpeLastWeek: 9, recovery: { level: 'baixa', reasons: [] }, stagnatedExercises: 0 }).deload).toBe(true));
});

describe('treinos perdidos', () => {
  const plan = beginnerPlan('2026-01-05');
  it('sugere encaixar no próximo dia livre sem dobrar', () => {
    // semana de 2026-01-05 (seg). Hoje: sábado 10; feitos A, B, D, E; perdeu C (qua).
    const sessions: WorkoutSession[] = ['A', 'B', 'D', 'E'].map((k, i) => ({ id: k, date: `2026-01-0${5 + i}`, planId: plan.id, dayKey: k, title: k, startedAt: 0, status: 'concluido' }));
    const r = reorganizeMissed(plan, sessions, '2026-01-10');
    expect(r.missed.map((m) => m.key)).toEqual(['C']);
    expect(r.moveTo?.date).toBe('2026-01-10');
  });
  it('não acusa treinos anteriores ao início do plano', () => {
    const late = beginnerPlan('2026-01-07'); // começou na quarta
    const r = reorganizeMissed(late, [], '2026-01-07');
    expect(r.missed).toEqual([]);
  });
});

describe('corrida', () => {
  it('8 semanas com volume de corrida crescente', () => {
    let prev = 0;
    for (let w = 1; w <= RUN_WEEKS; w++) {
      const run = runWorkout(w, 1).intervals.filter((i) => i.kind === 'corrida').reduce((a, i) => a + i.seconds, 0);
      expect(run).toBeGreaterThanOrEqual(prev);
      prev = run;
    }
    expect(totalSeconds(runWorkout(1, 1))).toBe(300 + 8 * 60 + 7 * 120 + 300);
    expect(runWorkout(1, 3).optional).toBe(true);
  });
  const run = (p: Partial<RunningSession>): RunningSession => ({ id: Math.random() + '', date: '2026-01-07', mode: 'gps', week: 2, session: 1, startedAt: 0, durationSec: 1800, distanceM: 3000, splits: [], completedPlan: true, effort: 5, talkTest: 'conversa', source: 'manual', ...p });
  it('avança após duas sessões confortáveis', () => expect(adaptRunPlan(2, [run({}), run({ session: 2 })]).action).toBe('avancar'));
  it('reduz dificuldade se não concluir', () => {
    const a = adaptRunPlan(3, [run({ week: 3, completedPlan: false }), run({ week: 3, completedPlan: false, session: 2 })]);
    expect(a.action).toBe('recuar');
    expect(a.nextWeek).toBe(2);
  });
  it('recua com sintomas', () => expect(adaptRunPlan(3, [run({ week: 3, symptoms: ['tontura'] })]).action).toBe('recuar'));
  it('haversine ~111 km por grau de latitude', () => expect(Math.round(haversine(0, 0, 1, 0) / 1000)).toBe(111));
  it('rastreador filtra precisão ruim e saltos; gera parciais', () => {
    const t = new RouteTracker();
    let ts = 0;
    expect(t.add({ lat: -23.55, lon: -46.63, ts, acc: 10 }, 0)).toBe(true);
    expect(t.add({ lat: -23.551, lon: -46.63, ts: (ts += 1000), acc: 80 }, 1)).toBe(false); // precisão ruim
    expect(t.add({ lat: -23.6, lon: -46.63, ts: (ts += 1000), acc: 5 }, 2)).toBe(false); // salto implausível
    for (let i = 1; i <= 120; i++) t.add({ lat: -23.55 - i * 0.0001, lon: -46.63, ts: (ts += 4000), acc: 5 }, i * 4);
    expect(t.distanceM).toBeGreaterThan(1300);
    expect(t.splits.length).toBe(1);
  });
  it('esteira: distância por velocidade', () => expect(treadmillDistance(6, 1800)).toBe(3000));
});
