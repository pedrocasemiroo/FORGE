import type { AppSettings, GoalBreakdown, MealEntry, MealSlotConfig, NutritionGoal, UserProfile } from './types';
import { round, sumNutrients, type Nutrients } from './units';
import { diffDays, hhmmToMinutes } from './dates';

/** Mifflin-St Jeor (1990). Retorna kcal/dia em repouso. */
export function bmrMifflin(sex: 'masculino' | 'feminino', weightKg: number, heightCm: number, age: number): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return round(sex === 'masculino' ? base + 5 : base - 161);
}

/**
 * Gasto líquido de uma sessão de exercício (MET líquido = MET − 1),
 * para não contar duas vezes o metabolismo de repouso já incluso no basal.
 * Fonte dos METs: Compendium of Physical Activities (Ainsworth et al., 2011/2024).
 */
export function netExerciseKcal(met: number, weightKg: number, minutes: number): number {
  return round(Math.max(0, met - 1) * weightKg * (minutes / 60));
}

export const MET = {
  musculacaoModerada: 3.5, // treino resistido, várias séries, esforço moderado
  caminhadaRapida: 4.3,
  corridaLeveIntervalada: 6.0, // caminhada/corrida alternada
} as const;

export interface GoalInputs {
  profile: Pick<UserProfile, 'sex' | 'heightCm' | 'age' | 'baseActivityFactor' | 'goal' | 'targetWeightKg'>;
  weightKg: number;
  trainingDaysPerWeek: number;
  workoutMinutes: number;
  runSessionsPerWeek: number;
  runMinutes: number;
  deficitKcal: number;
  proteinPerKg: number;
  fatPerKg: number;
  waterMl: number;
}

/**
 * Calcula metas transparentes:
 *  basal (Mifflin) × fator SEM exercício + média diária líquida do exercício planejado = gasto estimado.
 *  Déficit moderado limitado: nunca abaixo do basal e no máximo 25% do gasto.
 */
export function computeGoal(i: GoalInputs): Omit<NutritionGoal, 'id' | 'from' | 'source' | 'reason'> & { breakdown: GoalBreakdown } {
  const bmr = bmrMifflin(i.profile.sex, i.weightKg, i.profile.heightCm, i.profile.age);
  const baseline = round(bmr * i.profile.baseActivityFactor);
  const weekly =
    i.trainingDaysPerWeek * netExerciseKcal(MET.musculacaoModerada, i.weightKg, i.workoutMinutes) +
    i.runSessionsPerWeek * netExerciseKcal(MET.corridaLeveIntervalada, i.weightKg, i.runMinutes);
  const exerciseDaily = round(weekly / 7);
  const tdee = baseline + exerciseDaily;

  let deficit = 0;
  if (i.profile.goal === 'perda' || i.profile.goal === 'recomposicao') deficit = i.deficitKcal;
  if (i.profile.goal === 'ganho') deficit = -Math.abs(i.deficitKcal || 250);
  deficit = Math.min(deficit, round(tdee * 0.25)); // sem restrição extrema
  let kcal = tdee - deficit;
  let floorApplied = false;
  if (kcal < bmr) {
    kcal = bmr;
    floorApplied = true;
  }
  kcal = round(kcal / 10) * 10;

  const proteinG = round(i.proteinPerKg * i.weightKg);
  const fatG = Math.max(round(i.fatPerKg * i.weightKg), round((kcal * 0.2) / 9));
  const carbG = Math.max(0, round((kcal - proteinG * 4 - fatG * 9) / 4));
  const fiberG = Math.max(25, round((kcal / 1000) * 14));

  return {
    kcal,
    proteinG,
    fatG,
    carbG,
    fiberG,
    waterMl: i.waterMl,
    breakdown: {
      bmr,
      baseFactor: i.profile.baseActivityFactor,
      baseline,
      exerciseDaily,
      tdee,
      deficit: tdee - kcal,
      floorApplied,
      proteinPerKg: i.proteinPerKg,
      fatPerKg: i.fatPerKg,
    },
  };
}

/**
 * Hidratação progressiva: começa em `startMl` e sobe `stepMl` por semana até a meta.
 * Meta de referência ≈ 35 ml/kg (orientação geral; ajustável).
 */
export function hydrationTarget(h: AppSettings['hydration'], date: string): number {
  const weeks = Math.max(0, Math.floor(diffDays(date, h.startDate) / 7));
  return Math.min(h.targetMl, h.startMl + weeks * h.stepMl);
}

export function waterReference(weightKg: number): number {
  return round((weightKg * 35) / 50) * 50;
}

export interface DayIntake extends Nutrients {
  bySlot: Record<string, Nutrients>;
  /** Quantidade de itens com valor incerto (porção estimada ou dado incompleto). */
  uncertain: number;
}

export function dayIntake(entries: MealEntry[]): DayIntake {
  const bySlot: Record<string, Nutrients> = {};
  const groups = new Map<string, MealEntry[]>();
  for (const e of entries) groups.set(e.slot, [...(groups.get(e.slot) ?? []), e]);
  for (const [slot, list] of groups) bySlot[slot] = sumNutrients(list);
  return { ...sumNutrients(entries), bySlot, uncertain: entries.filter((e) => e.uncertain).length };
}

export interface Remaining {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
  pct: { kcal: number; protein: number; fat: number; carbs: number; fiber: number };
}

export function remaining(goal: Pick<NutritionGoal, 'kcal' | 'proteinG' | 'fatG' | 'carbG' | 'fiberG'>, intake: Nutrients): Remaining {
  const r = (g: number, v: number) => round(g - v, 1);
  const p = (g: number, v: number) => (g > 0 ? Math.min(2, v / g) : 0);
  return {
    kcal: round(goal.kcal - intake.kcal),
    protein: r(goal.proteinG, intake.protein),
    fat: r(goal.fatG, intake.fat),
    carbs: r(goal.carbG, intake.carbs),
    fiber: r(goal.fiberG, intake.fiber),
    pct: {
      kcal: p(goal.kcal, intake.kcal),
      protein: p(goal.proteinG, intake.protein),
      fat: p(goal.fatG, intake.fat),
      carbs: p(goal.carbG, intake.carbs),
      fiber: p(goal.fiberG, intake.fiber),
    },
  };
}

/**
 * Dieta adaptativa: redistribui o que falta entre as refeições ainda não feitas,
 * proporcionalmente às frações configuradas. Nunca sugere pular refeições nem
 * compensar excessos com jejum: se o dia já passou da meta, as próximas
 * refeições recebem uma porção mínima equilibrada (não zero) e a mensagem é neutra.
 */
export function redistribute(
  slots: MealSlotConfig[],
  eatenSlots: Set<string>,
  remainingKcal: number,
  nowMin: number,
): { slot: string; label: string; time: string; kcal: number; upcoming: boolean }[] {
  const pending = slots.filter((s) => s.enabled && !eatenSlots.has(s.slot) && hhmmToMinutes(s.time) >= nowMin - 45);
  const shareSum = pending.reduce((a, s) => a + (s.share || 0.1), 0) || 1;
  const budget = Math.max(remainingKcal, 0);
  return pending.map((s) => {
    const raw = (budget * (s.share || 0.1)) / shareSum;
    const minimal = s.optional ? 0 : 250; // refeição principal mantém porção mínima equilibrada
    return { slot: s.slot, label: s.label, time: s.time, kcal: round(Math.max(raw, minimal) / 10) * 10, upcoming: true };
  });
}

export function adaptiveMessage(rem: Remaining, hour: number): string {
  if (rem.kcal < -300)
    return 'O dia passou da meta — tudo bem, um dia não define o processo. Mantenha as próximas refeições simples, com proteína e vegetais, e siga o plano amanhã normalmente. Sem jejum ou compensação.';
  if (rem.kcal < 0) return 'Meta de calorias atingida. Se tiver fome, priorize proteína magra, vegetais e frutas.';
  if (rem.protein > 40 && hour >= 15) return `Faltam ${round(rem.protein)} g de proteína: priorize uma fonte proteica nas próximas refeições.`;
  if (rem.fiber > 12 && hour >= 15) return `Faltam ${round(rem.fiber)} g de fibras: feijão, frutas com casca, aveia e legumes ajudam.`;
  return `Restam ${round(rem.kcal)} kcal e ${round(Math.max(rem.protein, 0))} g de proteína distribuídos nas próximas refeições.`;
}
