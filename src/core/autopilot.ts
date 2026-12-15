import type { AutonomyMode, AutopilotRun } from './types';
import type { AutopilotTaskKey } from './defaults';

export type Risk = 'baixo' | 'medio' | 'alto';

export interface TaskDef {
  key: AutopilotTaskKey;
  name: string;
  description: string;
  risk: Risk;
  /** Intervalo mínimo entre execuções automáticas (min). */
  everyMin: number;
  /** Janela do dia (hora local) em que a tarefa faz sentido; null = qualquer hora. */
  window?: [number, number];
  /** dia da semana (0=dom) quando semanal */
  weekday?: number;
}

export const TASKS: TaskDef[] = [
  { key: 'dieta', name: 'Dieta adaptativa', description: 'Recalcula calorias/macros restantes e reorganiza as sugestões das próximas refeições após cada registro.', risk: 'baixo', everyMin: 15 },
  { key: 'musculacao', name: 'Personal trainer', description: 'Calcula progressão de cargas, detecta estagnação/fadiga e reorganiza treinos perdidos (sugestões).', risk: 'medio', everyMin: 360 },
  { key: 'corrida', name: 'Corrida inteligente', description: 'Avalia as sessões da semana e propõe avançar, repetir ou recuar no plano de 8 semanas.', risk: 'medio', everyMin: 360 },
  { key: 'relatorios', name: 'Relatórios', description: 'Gera relatórios diário (ontem), semanal (segunda), mensal (dia 1) e do ciclo de 60 dias.', risk: 'baixo', everyMin: 720 },
  { key: 'revisao-semanal', name: 'Revisão semanal', description: 'Analisa médias móveis e propõe ajustes de metas com justificativa (exige aprovação).', risk: 'alto', everyMin: 1440, weekday: 1 },
  { key: 'lembretes', name: 'Lembretes', description: 'Monta os lembretes contextuais do dia respeitando horário silencioso e limite diário.', risk: 'baixo', everyMin: 60 },
  { key: 'sincronizacao', name: 'Sincronização Apple Saúde', description: 'Processa dados recebidos via Atalho/arquivo de exportação, com deduplicação.', risk: 'baixo', everyMin: 30 },
  { key: 'base-nutricional', name: 'Base nutricional', description: 'Verifica integridade/versão da base TACO e do cache de alimentos online.', risk: 'baixo', everyMin: 1440 },
  { key: 'compras', name: 'Lista de compras', description: 'Gera a lista semanal pelo cardápio e estoque baixo (domingo). Nunca presume compras.', risk: 'baixo', everyMin: 1440, weekday: 0 },
  { key: 'briefing', name: 'Morning Briefing', description: 'Prepara o planejamento da manhã com treino, refeições, hábitos e clima (se autorizado).', risk: 'baixo', everyMin: 720, window: [5, 12] },
  { key: 'revisao-noturna', name: 'Revisão noturna', description: 'Resumo do dia, pendências e preparação de amanhã.', risk: 'baixo', everyMin: 720, window: [19, 24] },
  { key: 'backup', name: 'Backup local', description: 'Cria instantâneo local diário (mantém os 3 mais recentes) e lembra de exportar backup protegido.', risk: 'baixo', everyMin: 1440 },
  { key: 'memoria', name: 'Memória local', description: 'Aprende alimentos, horários e substituições frequentes (visível e editável).', risk: 'baixo', everyMin: 60 },
  { key: 'hidratacao', name: 'Hidratação progressiva', description: 'Sobe a meta de água gradualmente (degrau semanal) até a referência.', risk: 'medio', everyMin: 1440 },
];

export const TASK_MAP = new Map(TASKS.map((t) => [t.key, t]));

/**
 * Política de autonomia:
 *  manual     → nada roda sozinho além do recálculo de painéis (o usuário aciona).
 *  assistida  → tarefas de baixo risco rodam; médio/alto geram propostas para aprovação.
 *  automática → baixo e médio rodam; alto (metas/intensidade) SEMPRE exige confirmação.
 *  Medicamentos nunca são alterados em nenhum modo.
 */
export function policy(mode: AutonomyMode, risk: Risk): 'executar' | 'propor' | 'manual' {
  if (mode === 'manual') return risk === 'baixo' ? 'executar' : 'manual';
  if (mode === 'assistida') return risk === 'baixo' ? 'executar' : 'propor';
  return risk === 'alto' ? 'propor' : 'executar';
}

export function isDue(def: TaskDef, last: AutopilotRun | undefined, now: Date): boolean {
  if (def.window) {
    const h = now.getHours();
    if (h < def.window[0] || h >= def.window[1]) return false;
  }
  if (def.weekday != null && now.getDay() !== def.weekday && last && now.getTime() - last.ts < 7 * 86_400_000) return false;
  if (!last) return true;
  return now.getTime() - last.ts >= def.everyMin * 60_000;
}

export function nextRun(def: TaskDef, last: AutopilotRun | undefined, now: Date): Date | null {
  const base = last ? new Date(last.ts + def.everyMin * 60_000) : now;
  const d = new Date(Math.max(base.getTime(), now.getTime()));
  if (def.weekday != null) {
    while (d.getDay() !== def.weekday) d.setDate(d.getDate() + 1);
    if (d.getTime() !== base.getTime()) d.setHours(def.window?.[0] ?? 6, 0, 0, 0);
  }
  if (def.window) {
    if (d.getHours() < def.window[0]) d.setHours(def.window[0], 0, 0, 0);
    else if (d.getHours() >= def.window[1]) {
      d.setDate(d.getDate() + 1);
      d.setHours(def.window[0], 0, 0, 0);
    }
  }
  return d;
}
