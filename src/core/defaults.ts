import type { AppSettings, Habit, MealSlotConfig, Medication, Supplement, UserProfile } from './types';
import { today } from './dates';

/** Perfil inicial informado pelo usuário (editável em Perfil). */
export function defaultProfile(start: string = today()): UserProfile {
  return {
    id: 'me',
    name: 'Pedro',
    sex: 'masculino',
    age: 19,
    heightCm: 175,
    weightKg: 80,
    targetWeightKg: 74,
    goal: 'recomposicao',
    cycleStart: start,
    cycleDays: 60,
    perceivedFatAreas: ['abdômen', 'flancos', 'rosto'],
    workHoursSitting: 10,
    baseActivityFactor: 1.2,
    stressLevel: 7,
    notes: 'Sono bom; estresse meio alto; ansiedade; fome frequente; vontade de doces; dificuldade de disciplina. Água < 1 L/dia.',
    allergies: '',
    injuries: 'desconhecidas',
    foodPreferences: ['frango xadrez', 'ragu', 'empanado', 'churrasco', 'sanduíche'],
    acceptedFoods: ['ovos', 'tapioca', 'pão', 'aveia', 'banana', 'maçã', 'iogurte', 'frango', 'carne bovina', 'peixe', 'salada', 'legumes', 'arroz', 'feijão', 'macarrão'],
    experience: 'iniciante',
    equipment: 'academia-completa',
    watch: 'não identificado',
  };
}

export const DEFAULT_MEAL_SLOTS: MealSlotConfig[] = [
  { slot: 'cafe', label: 'Café da manhã', time: '07:40', enabled: true, optional: false, share: 0.2 },
  { slot: 'lanche-manha', label: 'Lanche da manhã', time: '09:40', enabled: true, optional: true, share: 0.1 },
  { slot: 'almoco', label: 'Almoço', time: '11:20', enabled: true, optional: false, share: 0.28 },
  { slot: 'lanche-tarde', label: 'Lanche da tarde', time: '14:30', enabled: true, optional: true, share: 0.1 },
  { slot: 'pre-treino', label: 'Pré-treino', time: '16:30', enabled: true, optional: true, share: 0.12 },
  { slot: 'pos-treino', label: 'Pós-treino', time: '18:30', enabled: false, optional: true, share: 0 },
  { slot: 'jantar', label: 'Jantar', time: '20:30', enabled: true, optional: false, share: 0.2 },
];

export const SLOT_LABEL: Record<string, string> = {
  cafe: 'Café da manhã',
  'lanche-manha': 'Lanche da manhã',
  almoco: 'Almoço',
  'lanche-tarde': 'Lanche da tarde',
  'pre-treino': 'Pré-treino',
  'pos-treino': 'Pós-treino',
  jantar: 'Jantar',
  ceia: 'Ceia',
};

export const AUTOPILOT_TASKS = [
  'dieta', 'musculacao', 'corrida', 'relatorios', 'lembretes', 'sincronizacao', 'base-nutricional',
  'compras', 'briefing', 'revisao-noturna', 'backup', 'memoria', 'revisao-semanal', 'hidratacao',
] as const;
export type AutopilotTaskKey = (typeof AUTOPILOT_TASKS)[number];

export function defaultSettings(start: string = today()): AppSettings {
  return {
    id: 'settings',
    theme: 'escuro',
    routine: {
      wake: '07:20',
      sleep: '21:30',
      workStart: '08:00',
      workEnd: '18:00',
      workout: '17:20',
      workoutMinutes: 60,
      trainingDays: [1, 2, 3, 4, 5],
      runDays: [3, 6],
      optionalRunDay: 0,
    },
    mealSlots: DEFAULT_MEAL_SLOTS.map((s) => ({ ...s })),
    autonomy: 'assistida',
    notifications: {
      enabled: false,
      quietHours: { start: '21:30', end: '07:20' },
      categories: {
        treino: true, agua: true, refeicoes: true, medicamentos: true, suplementos: true,
        planejamento: true, progresso: true, compras: true, registros: true,
      },
      waterIntervalMin: 90,
      maxPerDay: 12,
    },
    autopilot: Object.fromEntries(AUTOPILOT_TASKS.map((k) => [k, { enabled: true }])),
    online: { openFoodFacts: false, weather: false },
    hydration: { startMl: 1500, stepMl: 250, targetMl: 2800, startDate: start },
    deficitKcal: 400,
    proteinPerKg: 1.8,
    fatPerKg: 0.8,
    security: { lockEnabled: false, autoLockMinutes: 5 },
    memoryEnabled: true,
    voiceFeedback: true,
    haptics: true,
    onboarded: false,
    units: 'metrico',
  };
}

/** Medicamentos informados — SEM dose (não informada). Apenas lembretes. */
export function defaultMedications(): Medication[] {
  return [
    { id: 'med-concerta', name: 'Concerta', dose: 'conforme prescrição (dose não informada)', times: ['08:00'], active: true, notes: 'Somente lembrete. O FORGE nunca altera prescrição.' },
    { id: 'med-mirtazapina', name: 'Mirtazapina', dose: 'conforme prescrição (dose não informada)', times: ['20:00'], active: true, notes: 'Somente lembrete. O FORGE nunca altera prescrição.' },
  ];
}

/** Suplementos com cadastro editável. Valores nutricionais ficam vazios até o usuário informar pelo rótulo. */
export function defaultSupplements(): Supplement[] {
  return [
    { id: 'sup-whey', name: 'Whey protein', servingG: 30, times: [], active: true, notes: 'Preencha calorias/proteína pelo rótulo do seu produto.' },
    { id: 'sup-creatina', name: 'Creatina', servingG: 3, times: [], active: true, notes: 'Dose e horário conforme orientação profissional / rótulo.' },
  ];
}

export function defaultHabits(): Habit[] {
  return [
    { id: 'hab-agua', name: 'Meta de água', target: 1, unit: 'dia', active: true, builtin: true },
    { id: 'hab-proteina', name: 'Meta de proteína', target: 1, unit: 'dia', active: true, builtin: true },
    { id: 'hab-treino', name: 'Treino planejado', target: 1, unit: 'dia', active: true, builtin: true },
    { id: 'hab-sono', name: 'Dormir no horário', target: 1, unit: 'dia', active: true, builtin: true },
    { id: 'hab-registro', name: 'Registrar refeições', target: 1, unit: 'dia', active: true, builtin: true },
  ];
}
