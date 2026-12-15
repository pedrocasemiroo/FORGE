import type { DayContext } from './context';
import { formatLongDate, hhmmToMinutes, nowMinutes } from './dates';
import { fmt } from './units';
import { totalSeconds } from './running';

export interface BriefSection {
  icon: string;
  title: string;
  lines: string[];
  kind?: 'fato' | 'estimativa' | 'recomendacao';
}

/** Morning Briefing — somente com dados reais do contexto. */
export function morningBriefing(c: DayContext): BriefSection[] {
  const s: BriefSection[] = [];
  s.push({ icon: '📅', title: `${formatLongDate(c.date)} · dia ${c.journey.day}/${c.journey.totalDays}`, kind: 'fato',
    lines: [`Fase: ${c.journey.phase.name}. Foco: ${c.journey.phase.focus[0]}.`] });

  const plan: string[] = [];
  if (c.workoutDay) plan.push(`Musculação às ${c.settings.routine.workout}: ${c.workoutDay.title} (${c.workoutDay.exercises.length} exercícios).`);
  else plan.push('Sem musculação planejada hoje — dia de descanso ativo.');
  if (c.runWorkout) {
    const min = Math.round(totalSeconds(c.runWorkout) / 60);
    const optional = c.isOptionalRunDay ? ' (opcional — só se a recuperação estiver boa)' : '';
    plan.push(`Corrida: ${c.runWorkout.title}, ~${min} min${optional}.`);
  }
  if (c.recovery.level !== 'ok') plan.push(`Recuperação ${c.recovery.level} (${c.recovery.reasons.join(', ')}): sem aumentar intensidade hoje.`);
  s.push({ icon: '🏋️', title: 'Treino', lines: plan, kind: 'recomendacao' });

  const meals = c.settings.mealSlots.filter((m) => m.enabled).map((m) => `${m.time} ${m.label}${m.optional ? ' (opcional)' : ''}`);
  s.push({ icon: '🍽️', title: `Alimentação · meta ${fmt(c.goal.kcal)} kcal · ${fmt(c.goal.proteinG)} g proteína`, kind: 'fato', lines: [meals.join(' · ')] });

  const habits: string[] = [];
  habits.push(`Água: meta ${fmt(c.waterGoal)} ml hoje — leve a garrafa para o trabalho.`);
  const pend = c.meds.filter((m) => !m.taken && !m.skipped);
  if (pend.length) habits.push(`Lembretes de medicamentos: ${pend.map((m) => `${m.name} ${m.time}`).join(', ')}.`);
  if (c.lowStock.length) habits.push(`Despensa baixa: ${c.lowStock.slice(0, 3).map((p) => p.name).join(', ')}.`);
  if (c.pendingProposals) habits.push(`${c.pendingProposals} ajuste(s) da revisão semanal aguardando sua decisão.`);
  s.push({ icon: '✅', title: 'Prioridades', lines: habits, kind: 'recomendacao' });

  if (c.sleep) s.push({ icon: '😴', title: 'Sono', kind: 'fato', lines: [`Você registrou ${fmt(c.sleep.hours, 1)} h de sono.`] });

  if (c.runWorkout && c.weather) {
    const w = c.weather;
    const lines = [`${w.description}, ${fmt(w.temperatureC)}°C (sensação ${fmt(w.apparentC)}°C), vento ${fmt(w.windKmh)} km/h${w.precipitationProb != null ? `, chuva ${fmt(w.precipitationProb)}%` : ''}.`];
    if (w.apparentC >= 30) lines.push('Calor: hidrate-se antes, prefira esteira ou horário mais fresco e reduza o ritmo.');
    if ((w.precipitationProb ?? 0) >= 60) lines.push('Chance alta de chuva: considere a esteira.');
    s.push({ icon: '🌤️', title: 'Clima para a corrida', lines, kind: 'estimativa' });
  }
  if (c.weightForecast?.status === 'ok') s.push({ icon: '📈', title: 'Tendência', kind: 'estimativa', lines: [c.weightForecast.message] });
  return s;
}

/** Night Review — realizado, pendente, preparação de amanhã. Sem punição. */
export function nightReview(c: DayContext, tomorrow: { workoutTitle?: string; runTitle?: string; firstMeal?: string }): BriefSection[] {
  const s: BriefSection[] = [];
  const done: string[] = [];
  if (c.mealsLogged) done.push(`Alimentação: ${fmt(c.intake.kcal)} kcal, ${fmt(c.intake.protein)} g proteína, ${fmt(c.intake.fiber)} g fibras.`);
  done.push(`Água: ${fmt(c.waterMl)} de ${fmt(c.waterGoal)} ml.`);
  if (c.workoutSession) done.push(`Treino: ${c.workoutSession.title} (${c.workoutSession.status}).`);
  if (c.runToday) done.push(`Corrida: ${fmt(c.runToday.distanceM / 1000, 2)} km.`);
  if (c.steps != null) done.push(`Passos: ${fmt(c.steps)}.`);
  const meds = c.meds.filter((m) => m.taken).length;
  if (c.meds.length) done.push(`Medicamentos marcados: ${meds}/${c.meds.length}.`);
  s.push({ icon: '✔️', title: 'Realizado', lines: done, kind: 'fato' });

  const pending: string[] = [];
  if (!c.mealsLogged) pending.push('Nenhuma refeição registrada — se quiser, registre o que lembrar (estimativas são bem-vindas).');
  if (c.workoutDay && !c.workoutSession) pending.push(`Treino ${c.workoutDay.title} não registrado. Se não aconteceu, tudo bem: o FORGE reorganiza a semana.`);
  if (c.waterMl < c.waterGoal * 0.8) pending.push('Água abaixo da meta: amanhã, um copo ao acordar e a garrafa na mesa ajudam.');
  const pm = c.meds.filter((m) => !m.taken && !m.skipped && hhmmToMinutes(m.time) <= nowMinutes(c.now));
  if (pm.length) pending.push(`Marque os lembretes de ${pm.map((m) => m.name).join(', ')} se já tomou.`);
  if (pending.length) s.push({ icon: '⏳', title: 'Pendente', lines: pending, kind: 'fato' });

  const evo: string[] = [];
  if (c.remaining.protein <= 0) evo.push('Proteína do dia atingida. 💪');
  if (c.remaining.kcal >= -150 && c.remaining.kcal <= 250 && c.mealsLogged) evo.push('Calorias dentro da faixa planejada.');
  if (c.weightAvg7 != null) evo.push(`Média de peso (7 dias): ${fmt(c.weightAvg7, 1)} kg.`);
  if (evo.length) s.push({ icon: '📊', title: 'Evolução', lines: evo, kind: 'fato' });

  const t: string[] = [];
  if (tomorrow.workoutTitle) t.push(`Treino: ${tomorrow.workoutTitle} às ${c.settings.routine.workout} — separe roupa e garrafa.`);
  if (tomorrow.runTitle) t.push(`Corrida: ${tomorrow.runTitle}.`);
  if (tomorrow.firstMeal) t.push(`Primeira refeição: ${tomorrow.firstMeal}.`);
  t.push(`Dormir às ${c.settings.routine.sleep} e acordar às ${c.settings.routine.wake}.`);
  t.push('Deixe a marmita de amanhã pronta na geladeira.');
  s.push({ icon: '🌙', title: 'Amanhã', lines: t, kind: 'recomendacao' });
  return s;
}
