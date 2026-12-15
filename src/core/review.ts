import type { DailySummary, ISODate, NutritionGoal, Proposal, WeeklyReport } from './types';
import { addDays, formatShortDate, toISODate } from './dates';
import { mean, weekOverWeek, type Point } from './trends';
import { fmt, round } from './units';

export interface ReviewInput {
  weekEnd: ISODate; // domingo (último dia analisado)
  weights: Point[];
  waist: Point[];
  summaries: DailySummary[]; // últimos 14+ dias
  strengthChangePct: number | null; // variação de e1RM média dos exercícios principais (semana vs anterior)
  runSessions: number;
  goal: NutritionGoal;
  weightKg: number;
  hydrationNextMl: number | null; // próximo degrau de hidratação, se houver
}

const pid = (k: string, weekStart: string) => `${weekStart}:${k}`;

/**
 * Revisão semanal: compara médias de 7 dias (nunca uma pesagem isolada) e
 * propõe ajustes com justificativa. Mudanças de meta exigem confirmação.
 */
export function weeklyReview(i: ReviewInput): WeeklyReport {
  const weekStartDate = addDays(i.weekEnd, -6);
  const cur = i.summaries.filter((s) => s.date >= weekStartDate && s.date <= i.weekEnd);
  const prev = i.summaries.filter((s) => s.date >= addDays(weekStartDate, -7) && s.date < weekStartDate);
  const facts: string[] = [];
  const estimates: string[] = [];
  const recommendations: string[] = [];
  const proposals: Proposal[] = [];

  const w = weekOverWeek(i.weights, i.weekEnd);
  const waist = weekOverWeek(i.waist, i.weekEnd);
  const kcalAvg = mean(cur.filter((s) => s.mealsLogged > 0).map((s) => s.kcal));
  const protAvg = mean(cur.filter((s) => s.mealsLogged > 0).map((s) => s.protein));
  const hunger = mean(cur.map((s) => s.hungerAvg));
  const energy = mean(cur.map((s) => s.energyAvg));
  const sleep = mean(cur.map((s) => s.sleepHours));
  const water = mean(cur.map((s) => s.waterMl));
  const adherence = mean(cur.map((s) => s.adherence));
  const daysLogged = cur.filter((s) => s.mealsLogged > 0).length;
  const workouts = cur.filter((s) => s.workoutDone).length;
  const planned = cur.filter((s) => s.workoutPlanned).length;

  if (w.current != null) facts.push(`Peso médio da semana: ${fmt(w.current, 1)} kg (${w.nCurrent} pesagens).`);
  if (w.delta != null) facts.push(`Variação das médias semanais: ${w.delta > 0 ? '+' : ''}${fmt(w.delta, 2)} kg.`);
  if (waist.delta != null) facts.push(`Cintura (média): ${waist.delta > 0 ? '+' : ''}${fmt(waist.delta, 1)} cm vs semana anterior.`);
  facts.push(`Treinos: ${workouts} de ${planned} planejados; corridas: ${i.runSessions}.`);
  facts.push(`Dias com refeições registradas: ${daysLogged}/7.`);
  if (kcalAvg != null) facts.push(`Média registrada: ${fmt(kcalAvg)} kcal e ${fmt(protAvg ?? 0)} g de proteína (meta ${fmt(i.goal.kcal)} kcal / ${fmt(i.goal.proteinG)} g).`);
  if (water != null) facts.push(`Água média: ${fmt(water)} ml/dia.`);
  if (sleep != null) facts.push(`Sono médio registrado: ${fmt(sleep, 1)} h.`);
  if (hunger != null) facts.push(`Fome média: ${fmt(hunger, 1)}/10; energia média: ${energy != null ? fmt(energy, 1) : '—'}/10.`);
  if (i.strengthChangePct != null) facts.push(`Força estimada (e1RM médio): ${i.strengthChangePct > 0 ? '+' : ''}${fmt(i.strengthChangePct, 1)}%.`);

  const ratePct = w.delta != null && w.current ? (w.delta / w.current) * 100 : null;
  const enoughWeight = w.nCurrent >= 3 && w.nPrevious >= 3;

  if (!enoughWeight) {
    estimates.push('Pesagens insuficientes para avaliar tendência (são necessárias ≥ 3 por semana em 2 semanas). Nenhum ajuste de calorias proposto.');
  } else if (ratePct != null) {
    estimates.push(`Ritmo estimado: ${ratePct > 0 ? '+' : ''}${fmt(ratePct, 2)}% do peso por semana (inclui variação de água/glicogênio).`);
    if (ratePct < -1) {
      proposals.push({ id: pid('kcal-up', weekStartDate), area: 'calorias', title: `Aumentar meta para ${i.goal.kcal + 150} kcal`, requiresConfirmation: true, status: 'pendente',
        justification: 'Perda acima de 1% do peso por semana pode comprometer massa muscular, treino e fome. Um pequeno aumento protege a recomposição.',
        evidence: [`média semanal ${fmt(w.previous, 1)} → ${fmt(w.current, 1)} kg`, `${fmt(ratePct, 2)}%/semana`], change: { field: 'kcal', from: i.goal.kcal, to: i.goal.kcal + 150 } });
    } else if (ratePct > -0.15 && (adherence ?? 0) >= 0.75 && (hunger ?? 0) < 7 && !(waist.delta != null && waist.delta < -0.3)) {
      proposals.push({ id: pid('kcal-down', weekStartDate), area: 'calorias', title: `Reduzir meta para ${i.goal.kcal - 150} kcal`, requiresConfirmation: true, status: 'pendente',
        justification: 'Peso médio estável com boa adesão e fome controlada. Um ajuste pequeno (−150 kcal) mantém o déficit moderado. Rejeite se estiver satisfeito com a recomposição atual.',
        evidence: [`variação ${fmt(w.delta, 2)} kg`, `adesão ${fmt((adherence ?? 0) * 100)}%`, `fome ${fmt(hunger ?? 0, 1)}/10`], change: { field: 'kcal', from: i.goal.kcal, to: i.goal.kcal - 150 } });
    } else if (ratePct > -0.15 && waist.delta != null && waist.delta < -0.3) {
      recommendations.push('Peso estável com cintura diminuindo: sinal compatível com recomposição. Manter as metas.');
    }
  }

  if ((adherence ?? 1) < 0.6) {
    recommendations.push('Adesão abaixo de 60%: antes de mudar números, simplifique — 2 marmitas prontas, lanches planejados e lembretes nos horários críticos.');
  }
  if (hunger != null && hunger >= 7) {
    proposals.push({ id: pid('fome', weekStartDate), area: 'proteina', title: 'Mais volume e proteína nas refeições com mais fome', requiresConfirmation: false, status: 'pendente',
      justification: 'Fome média alta. Distribuir proteína em todas as refeições, aumentar vegetais/feijão e incluir fruta nos lanches costuma aumentar a saciedade sem mudar a meta.',
      evidence: [`fome média ${fmt(hunger, 1)}/10`] });
  }
  if (protAvg != null && protAvg < i.goal.proteinG * 0.8) {
    recommendations.push(`Proteína média ${fmt(protAvg)} g (< 80% da meta). Inclua uma fonte proteica no café e nos lanches (ovos, iogurte, frango).`);
  }
  if (sleep != null && sleep < 7) recommendations.push('Sono médio < 7 h: priorize o horário de dormir (21h30); recuperação afeta fome, treino e humor.');
  if (i.strengthChangePct != null && i.strengthChangePct < -5 && (energy ?? 10) <= 5) {
    proposals.push({ id: pid('recuperacao', weekStartDate), area: 'recuperacao', title: 'Semana de treino mais leve (deload)', requiresConfirmation: true, status: 'pendente',
      justification: 'Queda de força com energia baixa sugere fadiga acumulada. Reduzir ~40% das séries por uma semana, mantendo as cargas.',
      evidence: [`força ${fmt(i.strengthChangePct, 1)}%`, `energia ${fmt(energy ?? 0, 1)}/10`] });
  }
  if (i.hydrationNextMl != null && water != null && water >= i.goal.waterMl * 0.85 && i.hydrationNextMl > i.goal.waterMl) {
    proposals.push({ id: pid('agua', weekStartDate), area: 'agua', title: `Subir meta de água para ${fmt(i.hydrationNextMl)} ml`, requiresConfirmation: false, status: 'pendente',
      justification: 'Meta de água atual cumprida em ≥ 85%: próximo degrau da hidratação progressiva.', evidence: [`média ${fmt(water)} ml`], change: { field: 'waterMl', from: i.goal.waterMl, to: i.hydrationNextMl } });
  }
  if (!proposals.length && !recommendations.length) recommendations.push('Siga o plano atual. Consistência > perfeição.');

  return {
    id: `semanal-${weekStartDate}`,
    weekStart: weekStartDate,
    generatedAt: Date.now(),
    kind: 'semanal',
    facts,
    estimates,
    recommendations,
    proposals,
    metrics: {
      weightAvg: w.current, weightDelta: w.delta, waistDelta: waist.delta, kcalAvg, proteinAvg: protAvg, hungerAvg: hunger, energyAvg: energy,
      sleepAvg: sleep, waterAvg: water, adherence, workouts, plannedWorkouts: planned, runs: i.runSessions, strengthChangePct: i.strengthChangePct,
      prevDays: prev.length,
    },
  };
}

/** Pontuação de adesão do dia (0–1), sem punição: média de metas atingidas que se aplicam ao dia. */
export function dayAdherence(s: Pick<DailySummary, 'kcal' | 'protein' | 'waterMl' | 'goalKcal' | 'goalProtein' | 'goalWater' | 'workoutPlanned' | 'workoutDone' | 'mealsLogged' | 'medsPlanned' | 'medsTaken'>): number {
  const parts: number[] = [];
  if (s.mealsLogged > 0) {
    const kcalOk = s.goalKcal > 0 ? 1 - Math.min(1, Math.abs(s.kcal - s.goalKcal) / (s.goalKcal * 0.25)) : 0;
    parts.push(Math.max(0, kcalOk));
    parts.push(Math.min(1, s.goalProtein > 0 ? s.protein / s.goalProtein : 0));
  } else parts.push(0);
  parts.push(Math.min(1, s.goalWater > 0 ? s.waterMl / s.goalWater : 0));
  if (s.workoutPlanned) parts.push(s.workoutDone ? 1 : 0);
  if (s.medsPlanned > 0) parts.push(s.medsTaken / s.medsPlanned);
  return round(parts.reduce((a, b) => a + b, 0) / parts.length, 2);
}

export function describeProposalDecision(p: Proposal): string {
  const when = p.decidedAt ? formatShortDate(toISODate(new Date(p.decidedAt))) : '';
  return `${p.title} — ${p.status}${when ? ` em ${when}` : ''}`;
}
