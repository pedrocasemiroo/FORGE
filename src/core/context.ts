import type {
  AppSettings, HungerEntry, ISODate, Medication, MoodEntry, NutritionGoal, PantryItem, RunWorkout, RunningSession, SleepEntry, Supplement,
  UserProfile, WorkoutDay, WorkoutSession,
} from './types';
import type { DayIntake, Remaining } from './nutrition';
import type { Forecast } from './trends';
import type { JourneyState } from './journey';
import type { RecoveryState } from './training';

export interface WeatherNow {
  temperatureC: number;
  apparentC: number;
  precipitationProb: number | null;
  windKmh: number;
  uv: number | null;
  description: string;
  fetchedAt: number;
  source: string;
}

export interface DoseStatus {
  id: string;
  name: string;
  time: string;
  taken: boolean;
  skipped: boolean;
}

/** Fotografia do dia montada pelo motor de inteligência a partir dos dados reais. */
export interface DayContext {
  date: ISODate;
  now: Date;
  profile: UserProfile;
  settings: AppSettings;
  goal: NutritionGoal;
  intake: DayIntake;
  remaining: Remaining;
  mealsLogged: number;
  eatenSlots: Set<string>;
  waterMl: number;
  waterGoal: number;
  weightToday: number | null;
  weightAvg7: number | null;
  currentWeight: number;
  weightForecast: Forecast | null;
  workoutDay: WorkoutDay | undefined;
  workoutSession: WorkoutSession | undefined;
  isRunDay: boolean;
  isOptionalRunDay: boolean;
  runWorkout: RunWorkout | null;
  runToday: RunningSession | undefined;
  sleep: SleepEntry | undefined;
  hunger: HungerEntry | undefined;
  mood: MoodEntry | undefined;
  meds: DoseStatus[];
  supplements: DoseStatus[];
  medications: Medication[];
  supplementList: Supplement[];
  nextMeal: { slot: string; label: string; time: string; kcal: number } | null;
  journey: JourneyState;
  recovery: RecoveryState;
  pendingProposals: number;
  lowStock: PantryItem[];
  steps: number | null;
  weather: WeatherNow | null;
}
