import type { ISODate } from './types';
import { diffDays } from './dates';

export interface JourneyPhase {
  key: 'adaptacao' | 'consistencia' | 'evolucao' | 'consolidacao';
  name: string;
  from: number;
  to: number;
  focus: string[];
}

export const PHASES: JourneyPhase[] = [
  { key: 'adaptacao', name: 'Adaptação', from: 1, to: 14,
    focus: ['Aprender a técnica dos exercícios com carga confortável', 'Registrar refeições sem julgamento', 'Subir a água gradualmente', 'Caminhada/corrida leve (semanas 1–2)'] },
  { key: 'consistencia', name: 'Consistência', from: 15, to: 30,
    focus: ['Treinar os 5 dias planejados sempre que possível', 'Proteína perto da meta na maioria dos dias', 'Marmitas e lanches planejados', 'Primeira revisão de metas com médias semanais'] },
  { key: 'evolucao', name: 'Evolução', from: 31, to: 45,
    focus: ['Progressão de cargas pela dupla progressão', 'Corrida com blocos mais longos', 'Ajustes finos pela revisão semanal', 'Fome e doces: estratégias que funcionaram'] },
  { key: 'consolidacao', name: 'Consolidação', from: 46, to: 60,
    focus: ['Manter hábitos que funcionaram', 'Revisão completa: peso médio, medidas, força, corrida', 'Fotos e medidas finais', 'Planejar o próximo ciclo'] },
];

export interface JourneyState {
  day: number; // 1..cycleDays (0 = ainda não começou)
  totalDays: number;
  phase: JourneyPhase;
  progress: number; // 0–1
  finished: boolean;
  daysLeft: number;
}

export function journeyState(cycleStart: ISODate, date: ISODate, cycleDays = 60): JourneyState {
  const raw = diffDays(date, cycleStart) + 1;
  const day = Math.max(0, Math.min(raw, cycleDays));
  const scaled = Math.max(1, Math.round((Math.max(day, 1) / cycleDays) * 60));
  const phase = PHASES.find((p) => scaled >= p.from && scaled <= p.to) ?? PHASES[PHASES.length - 1];
  return { day, totalDays: cycleDays, phase, progress: day / cycleDays, finished: raw > cycleDays, daysLeft: Math.max(0, cycleDays - day) };
}
