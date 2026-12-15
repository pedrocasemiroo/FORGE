// Entidades do FORGE. Todas as datas de calendário são strings ISO locais "YYYY-MM-DD";
// timestamps (`ts`) são epoch ms. Toda entidade persistida tem `id` string.

export type ISODate = string; // YYYY-MM-DD (data local)
export type HHMM = string; // "07:40"

export type Source = 'manual' | 'voz' | 'ia' | 'apple-saude' | 'atalho' | 'importacao' | 'automatico';

export interface Entity {
  id: string;
  createdAt?: number;
  updatedAt?: number;
}

export type Sex = 'masculino' | 'feminino';
export type GoalType = 'recomposicao' | 'perda' | 'manutencao' | 'ganho';

export interface UserProfile extends Entity {
  name: string;
  sex: Sex;
  birthYear?: number;
  age: number;
  heightCm: number;
  weightKg: number; // peso inicial informado (o atual vem de WeightEntry)
  targetWeightKg: number;
  goal: GoalType;
  cycleStart: ISODate;
  cycleDays: number;
  perceivedFatAreas: string[];
  workHoursSitting: number;
  /** fator de atividade SEM exercício estruturado (evita duplicar exercício) */
  baseActivityFactor: number;
  stressLevel: number; // 0-10 autorrelato inicial
  notes: string;
  allergies: string;
  injuries: string;
  foodPreferences: string[];
  acceptedFoods: string[];
  experience: 'iniciante' | 'intermediario' | 'avancado';
  equipment: 'academia-completa' | 'casa' | 'misto';
  watch: string;
}

export interface Routine {
  wake: HHMM;
  sleep: HHMM;
  workStart: HHMM;
  workEnd: HHMM;
  workout: HHMM;
  workoutMinutes: number;
  trainingDays: number[]; // 0=domingo … 6=sábado
  runDays: number[];
  optionalRunDay: number | null;
}

export type MealSlot = 'cafe' | 'lanche-manha' | 'almoco' | 'lanche-tarde' | 'pre-treino' | 'pos-treino' | 'jantar' | 'ceia';

export interface MealSlotConfig {
  slot: MealSlot;
  label: string;
  time: HHMM;
  enabled: boolean;
  optional: boolean;
  share: number; // fração sugerida das calorias do dia (0–1)
}

export interface NutritionGoal extends Entity {
  from: ISODate;
  kcal: number;
  proteinG: number;
  fatG: number;
  carbG: number;
  fiberG: number;
  waterMl: number;
  source: 'calculado' | 'manual' | 'revisao-semanal';
  reason: string;
  breakdown?: GoalBreakdown;
}

export interface GoalBreakdown {
  bmr: number;
  baseFactor: number;
  baseline: number; // bmr * fator (sem exercício)
  exerciseDaily: number; // média diária líquida do exercício planejado
  tdee: number;
  deficit: number;
  floorApplied: boolean;
  proteinPerKg: number;
  fatPerKg: number;
}

export type FoodSource = 'TACO' | 'Open Food Facts' | 'manual' | 'receita' | 'suplemento';

export interface Food extends Entity {
  name: string;
  category: string;
  source: FoodSource;
  sourceRef?: string; // código TACO, código de barras etc.
  barcode?: string;
  prep?: string | null;
  // por 100 g (ou 100 ml)
  kcal: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  fiber: number | null;
  sodium: number | null;
  traces?: string;
  measures: HouseholdMeasure[];
  favorite?: boolean;
  verified: boolean; // TACO = verificado; OFF = colaborativo; manual = do usuário
  license?: string;
}

export interface HouseholdMeasure {
  n: string; // nome
  g: number; // gramas
  d?: string; // descrição da fonte
}

export interface FoodPortion extends Entity {
  foodId: string;
  name: string;
  grams: number;
}

export interface Meal extends Entity {
  date: ISODate;
  slot: MealSlot;
  time?: HHMM;
  note?: string;
  photoId?: string;
}

export interface MealEntry extends Entity {
  date: ISODate;
  slot: MealSlot;
  mealId: string;
  foodId: string;
  foodName: string;
  grams: number;
  measureLabel?: string;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
  source: Source;
  dataSource: FoodSource;
  uncertain: boolean; // valores com incerteza (porção estimada, dado incompleto)
  ts: number;
}

export interface RecipeIngredient {
  foodId: string;
  name: string;
  grams: number;
}

export interface Recipe extends Entity {
  name: string;
  ingredients: RecipeIngredient[];
  servings: number;
  cookedYieldG?: number;
  steps: string[];
  prepMinutes: number;
  tags: string[];
  builtin?: boolean;
  marmita?: boolean;
  economic?: boolean;
}

export type PantryUnit = 'g' | 'ml' | 'un';

export interface PantryItem extends Entity {
  name: string;
  foodId?: string;
  qty: number;
  unit: PantryUnit;
  gramsPerUnit?: number;
  lowAt: number;
  category: string;
  pricePerUnit?: number; // preço real informado pelo usuário (R$ por unidade de compra)
  priceUnitLabel?: string;
  leftover?: boolean;
  expiresOn?: ISODate;
}

export interface ShoppingItem {
  id: string;
  name: string;
  qty: number;
  unit: PantryUnit;
  category: string;
  checked: boolean;
  reason?: string;
  foodId?: string;
  price?: number;
}

export interface ShoppingList extends Entity {
  title: string;
  createdAt: number;
  weekStart?: ISODate;
  items: ShoppingItem[];
  status: 'aberta' | 'concluida';
  generated: boolean;
}

export interface WaterEntry extends Entity {
  date: ISODate;
  ts: number;
  ml: number;
  source: Source;
  externalId?: string;
}

export interface WeightEntry extends Entity {
  date: ISODate;
  ts: number;
  kg: number;
  source: Source;
  externalId?: string;
}

export interface BodyMeasurement extends Entity {
  date: ISODate;
  waistCm?: number;
  chestCm?: number;
  armCm?: number;
  thighCm?: number;
  hipCm?: number;
  bodyFatPct?: number; // somente quando medido (método informado)
  bodyFatMethod?: string;
}

export type PhotoPose = 'frente' | 'lado' | 'costas' | 'refeicao';

export interface ProgressPhoto extends Entity {
  date: ISODate;
  pose: PhotoPose;
  blob: Blob;
  mime: string;
  width?: number;
  height?: number;
}

export type MuscleGroup =
  | 'peito' | 'costas' | 'ombros' | 'biceps' | 'triceps' | 'antebraco'
  | 'quadriceps' | 'posterior' | 'gluteos' | 'panturrilha' | 'abdomen' | 'lombar';

export interface Exercise extends Entity {
  name: string;
  primary: MuscleGroup[];
  secondary: MuscleGroup[];
  equipment: string;
  pattern: 'empurrar' | 'puxar' | 'agachar' | 'dobrar-quadril' | 'isolado' | 'core' | 'carregar';
  loadIncrementKg: number;
  instructions: string[];
  cues: string[];
  mistakes: string[];
  substitutions: string[]; // ids
  custom?: boolean;
  level: 'iniciante' | 'intermediario';
}

export interface PlannedExercise {
  exerciseId: string;
  sets: number;
  repMin: number;
  repMax: number;
  restSec: number;
  targetRir: number;
  note?: string;
}

export interface WorkoutDay {
  key: string; // 'A', 'B', ...
  weekday: number;
  title: string;
  focus: string;
  exercises: PlannedExercise[];
}

export interface WorkoutPlan extends Entity {
  name: string;
  days: WorkoutDay[];
  active: boolean;
  startedOn: ISODate;
  deloadUntil?: ISODate;
}

export interface WorkoutSession extends Entity {
  date: ISODate;
  planId: string;
  dayKey: string;
  title: string;
  startedAt: number;
  endedAt?: number;
  status: 'em-andamento' | 'concluido' | 'parcial' | 'cancelado';
  rpe?: number; // esforço percebido da sessão (0-10)
  discomfort?: string;
  notes?: string;
}

export interface ExerciseSet extends Entity {
  sessionId: string;
  date: ISODate;
  exerciseId: string;
  setIndex: number;
  reps: number;
  loadKg: number;
  rir?: number;
  rpe?: number;
  pain: boolean;
  completed: boolean;
  ts: number;
}

export interface RunInterval {
  kind: 'aquecimento' | 'corrida' | 'caminhada' | 'desaquecimento';
  seconds: number;
}

export interface RunWorkout {
  week: number;
  session: number; // 1, 2, 3(opcional)
  optional: boolean;
  title: string;
  intervals: RunInterval[];
}

export interface RunningPlan extends Entity {
  startDate: ISODate;
  currentWeek: number;
  history: { date: ISODate; from: number; to: number; reason: string }[];
  active: boolean;
}

export interface RunSplit {
  km: number;
  seconds: number;
}

export interface RunningSession extends Entity {
  date: ISODate;
  mode: 'gps' | 'esteira' | 'manual';
  week?: number;
  session?: number;
  startedAt: number;
  durationSec: number; // tempo em movimento
  distanceM: number;
  splits: RunSplit[];
  completedPlan: boolean;
  effort?: number; // 0–10
  talkTest?: 'conversa' | 'frases-curtas' | 'nao-conseguia';
  treadmill?: { speedKmh?: number; inclinePct?: number };
  avgHr?: number; // apenas se medido por dispositivo/importado
  symptoms?: string[];
  notes?: string;
  source: Source;
  externalId?: string;
}

export interface RunningRoute extends Entity {
  sessionId: string;
  points: [number, number, number, number][]; // lat, lon, ts, accuracy
}

export interface Medication extends Entity {
  name: string;
  dose: string; // texto livre informado pelo usuário; nunca calculado
  times: HHMM[];
  active: boolean;
  stock?: number;
  lowStockAt?: number;
  notes?: string;
}

export interface MedicationLog extends Entity {
  medicationId: string;
  date: ISODate;
  time: HHMM;
  status: 'tomado' | 'pulado';
  ts: number;
}

export interface Supplement extends Entity {
  name: string;
  servingG: number;
  times: HHMM[];
  active: boolean;
  stock?: number; // em porções
  kcalPerServing?: number;
  proteinPerServing?: number;
  carbsPerServing?: number;
  fatPerServing?: number;
  notes?: string;
}

export interface SupplementLog extends Entity {
  supplementId: string;
  date: ISODate;
  time: HHMM;
  status: 'tomado' | 'pulado';
  ts: number;
}

export interface SleepEntry extends Entity {
  date: ISODate; // data em que acordou
  bedtime?: HHMM;
  wake?: HHMM;
  hours: number;
  quality?: number; // 1–5
  source: Source;
  externalId?: string;
}

export interface HungerEntry extends Entity {
  date: ISODate;
  ts: number;
  hunger: number; // 0–10
  satiety?: number; // 0–10
  sweetCraving?: number; // 0–10
  note?: string;
}

export interface MoodEntry extends Entity {
  date: ISODate;
  ts: number;
  energy?: number; // 0–10
  stress?: number; // 0–10
  anxiety?: number; // 0–10
  soreness?: number; // 0–10 (dor muscular tardia, autorrelato)
  reflection?: string;
}

export interface ActivityEntry extends Entity {
  date: ISODate;
  steps?: number;
  distanceM?: number;
  activeKcal?: number;
  restingKcal?: number;
  restingHr?: number;
  source: Source;
  sourceName?: string;
}

export interface Habit extends Entity {
  name: string;
  target: number;
  unit: string;
  active: boolean;
  builtin?: boolean;
}

export interface HabitLog extends Entity {
  habitId: string;
  date: ISODate;
  value: number;
}

export interface Achievement extends Entity {
  key: string;
  title: string;
  description: string;
  date: ISODate;
}

export interface DailySummary extends Entity {
  date: ISODate; // id = date
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
  waterMl: number;
  weightKg?: number;
  steps?: number;
  workoutDone: boolean;
  workoutPlanned: boolean;
  runDone: boolean;
  runDistanceM: number;
  sleepHours?: number;
  hungerAvg?: number;
  energyAvg?: number;
  stressAvg?: number;
  medsTaken: number;
  medsPlanned: number;
  goalKcal: number;
  goalProtein: number;
  goalWater: number;
  adherence: number; // 0–1
  mealsLogged: number;
  computedAt: number;
}

export type ProposalStatus = 'pendente' | 'aprovada' | 'rejeitada' | 'aplicada-automaticamente';

export interface Proposal {
  id: string;
  area: 'calorias' | 'proteina' | 'agua' | 'treino' | 'corrida' | 'habito' | 'recuperacao';
  title: string;
  justification: string;
  evidence: string[];
  change?: { field: string; from: number; to: number };
  requiresConfirmation: boolean;
  status: ProposalStatus;
  decidedAt?: number;
}

export interface WeeklyReport extends Entity {
  weekStart: ISODate; // segunda-feira
  generatedAt: number;
  kind: 'semanal' | 'mensal' | 'ciclo';
  facts: string[];
  estimates: string[];
  recommendations: string[];
  proposals: Proposal[];
  metrics: Record<string, number | null>;
}

export type AutonomyMode = 'manual' | 'assistida' | 'automatica';

export interface QuietHours {
  start: HHMM;
  end: HHMM;
}

export type NotificationCategory =
  | 'treino' | 'agua' | 'refeicoes' | 'medicamentos' | 'suplementos' | 'planejamento' | 'progresso' | 'compras' | 'registros';

export interface AppSettings extends Entity {
  theme: 'escuro' | 'claro' | 'sistema';
  routine: Routine;
  mealSlots: MealSlotConfig[];
  autonomy: AutonomyMode;
  notifications: {
    enabled: boolean;
    quietHours: QuietHours;
    categories: Record<NotificationCategory, boolean>;
    waterIntervalMin: number;
    maxPerDay: number;
  };
  autopilot: Record<string, { enabled: boolean; paused?: boolean }>;
  online: {
    openFoodFacts: boolean;
    weather: boolean;
  };
  hydration: { startMl: number; stepMl: number; targetMl: number; startDate: ISODate };
  deficitKcal: number;
  proteinPerKg: number;
  fatPerKg: number;
  security: {
    lockEnabled: boolean;
    pinHash?: string;
    pinSalt?: string;
    webauthnCredentialId?: string;
    autoLockMinutes: number;
  };
  memoryEnabled: boolean;
  voiceFeedback: boolean;
  haptics: boolean;
  onboarded: boolean;
  lastHealthSync?: number;
  lastBackupAt?: number;
  units: 'metrico';
}

export interface MemoryItem extends Entity {
  kind: 'alimento' | 'refeicao' | 'horario' | 'substituicao' | 'exercicio' | 'dificuldade' | 'receita' | 'fome';
  key: string;
  label: string;
  count: number;
  lastSeen: number;
  data?: Record<string, unknown>;
  enabled: boolean;
}

export type TaskStatus = 'sucesso' | 'erro' | 'ignorada' | 'pendente-aprovacao';

export interface AutopilotRun extends Entity {
  task: string;
  ts: number;
  status: TaskStatus;
  result: string;
  justification: string;
  error?: string;
}

export interface LogEntry extends Entity {
  ts: number;
  level: 'info' | 'warn' | 'error';
  code: string; // nunca contém dados de saúde
  detail?: string;
}

export interface SyncRecord extends Entity {
  key: string; // chave de deduplicação
  kind: string;
  ts: number;
}
