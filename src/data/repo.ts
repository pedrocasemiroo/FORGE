import { Database, saveSnapshot, DB_VERSION, STORE_NAMES, type StoreName } from './db';
import { uid } from './uid';
import { log } from './log';
import { decryptJSON, encryptJSON, sha256Hex, type EncryptedBackup } from './security';
import type {
  ActivityEntry, AppSettings, BodyMeasurement, DailySummary, ExerciseSet, Food, HHMM, HungerEntry, ISODate, Meal, MealEntry, MealSlot,
  Medication, MedicationLog, MemoryItem, MoodEntry, NutritionGoal, PantryItem, ProgressPhoto, Recipe, RunningPlan, RunningRoute,
  RunningSession, ShoppingList, SleepEntry, Source, Supplement, SupplementLog, UserProfile, WaterEntry, WeightEntry, WorkoutPlan,
  WorkoutSession, Habit, Achievement, WeeklyReport, AutopilotRun, SyncRecord,
} from '../core/types';
import { defaultHabits, defaultMedications, defaultProfile, defaultSettings, defaultSupplements } from '../core/defaults';
import { computeGoal, dayIntake, hydrationTarget, redistribute, remaining } from '../core/nutrition';
import { nutrientsFor, round } from '../core/units';
import { addDays, diffDays, hhmmToMinutes, lastNDays, nowMinutes, timeOf, today, weekday } from '../core/dates';
import { tacoToFoods, type TacoFile } from '../core/foods';
import { beginnerPlan, dayForDate, recoveryState } from '../core/training';
import { runWorkout } from '../core/running';
import { journeyState } from '../core/journey';
import { forecast, mean, movingAverage } from '../core/trends';
import { applyDeduction, lowStock } from '../core/pantry';
import { learnFromMeal } from '../core/memory';
import { dayAdherence } from '../core/review';
import type { DayContext, DoseStatus, WeatherNow } from '../core/context';
import { BUILTIN_RECIPES } from '../core/mealplan';

export interface AddFoodInput {
  date: ISODate;
  slot: MealSlot;
  food: Food;
  grams: number;
  measureLabel?: string;
  source?: Source;
  uncertain?: boolean;
  ts?: number;
  photoId?: string;
}

export class Repo {
  tacoFoods: Food[] = [];
  customFoods: Food[] = [];
  foodMap = new Map<string, Food>();
  tacoMeta: TacoFile['meta'] | null = null;
  weather: WeatherNow | null = null;

  constructor(public db: Database) {}

  // ---------------------------------------------------------------- init
  async init(taco: TacoFile | null, now = new Date()): Promise<{ seeded: boolean }> {
    if (taco) {
      this.tacoMeta = taco.meta;
      this.tacoFoods = tacoToFoods(taco);
    }
    const seeded = await this.seedIfEmpty(today(now));
    await this.reloadFoods();
    return { seeded };
  }

  async reloadFoods(): Promise<void> {
    this.customFoods = await this.db.getAll<Food>('foods');
    const favs = new Set(this.customFoods.filter((f) => f.favorite && f.source === 'TACO').map((f) => f.id));
    this.foodMap = new Map();
    for (const f of this.tacoFoods) this.foodMap.set(f.id, favs.has(f.id) ? { ...f, favorite: true } : f);
    for (const f of this.customFoods) if (f.source !== 'TACO') this.foodMap.set(f.id, f);
  }

  allFoods(): Food[] {
    return [...this.foodMap.values()];
  }

  async seedIfEmpty(date: ISODate): Promise<boolean> {
    if (await this.db.get('profile', 'me')) return false;
    const profile = defaultProfile(date);
    const settings = defaultSettings(date);
    await this.db.put('profile', profile, { silent: true });
    await this.db.put('settings', settings, { silent: true });
    await this.db.putMany('medications', defaultMedications(), { silent: true });
    await this.db.putMany('supplements', defaultSupplements(), { silent: true });
    await this.db.putMany('habits', defaultHabits(), { silent: true });
    await this.db.putMany('recipes', BUILTIN_RECIPES, { silent: true });
    await this.db.put('workoutPlans', beginnerPlan(date, settings.routine.trainingDays), { silent: true });
    await this.db.put<RunningPlan>('runningPlans', { id: 'run-plan', startDate: date, currentWeek: 1, history: [], active: true }, { silent: true });
    await this.recalcGoal('Metas iniciais calculadas a partir do perfil.', 'calculado', date, profile, settings, profile.weightKg);
    log('info', 'seed.ok');
    return true;
  }

  // ---------------------------------------------------------------- perfil/config
  async profile(): Promise<UserProfile> {
    return (await this.db.get<UserProfile>('profile', 'me')) ?? defaultProfile();
  }
  async settings(): Promise<AppSettings> {
    const s = await this.db.get<AppSettings>('settings', 'settings');
    const d = defaultSettings();
    if (!s) return d;
    // mescla para tolerar novos campos em versões futuras
    return { ...d, ...s, routine: { ...d.routine, ...s.routine }, notifications: { ...d.notifications, ...s.notifications, categories: { ...d.notifications.categories, ...s.notifications?.categories } }, online: { ...d.online, ...s.online }, security: { ...d.security, ...s.security }, hydration: { ...d.hydration, ...s.hydration }, autopilot: { ...d.autopilot, ...s.autopilot } };
  }
  async saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const s = { ...(await this.settings()), ...patch };
    await this.db.put('settings', s);
    return s;
  }
  async saveProfile(patch: Partial<UserProfile>): Promise<UserProfile> {
    const p = { ...(await this.profile()), ...patch };
    await this.db.put('profile', p);
    return p;
  }

  // ---------------------------------------------------------------- metas
  async goals(): Promise<NutritionGoal[]> {
    return (await this.db.getAll<NutritionGoal>('nutritionGoals')).sort((a, b) => a.from.localeCompare(b.from) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
  }
  async goalFor(date: ISODate): Promise<NutritionGoal> {
    const all = await this.goals();
    const g = [...all].reverse().find((x) => x.from <= date) ?? all[0];
    if (g) return g;
    return this.recalcGoal('Metas recalculadas (nenhuma meta encontrada).', 'calculado', date);
  }

  async recalcGoal(reason: string, source: NutritionGoal['source'], date: ISODate = today(), profile?: UserProfile, settings?: AppSettings, weightKg?: number): Promise<NutritionGoal> {
    const p = profile ?? (await this.profile());
    const s = settings ?? (await this.settings());
    const w = weightKg ?? (await this.currentWeight());
    const runs = s.routine.runDays.length;
    const r = computeGoal({
      profile: p,
      weightKg: w,
      trainingDaysPerWeek: s.routine.trainingDays.length,
      workoutMinutes: s.routine.workoutMinutes,
      runSessionsPerWeek: runs,
      runMinutes: 30,
      deficitKcal: s.deficitKcal,
      proteinPerKg: s.proteinPerKg,
      fatPerKg: s.fatPerKg,
      waterMl: hydrationTarget(s.hydration, date),
    });
    const goal: NutritionGoal = { id: uid('goal-'), from: date, source, reason, ...r };
    await this.db.put('nutritionGoals', goal);
    return goal;
  }

  async setManualGoal(date: ISODate, values: Pick<NutritionGoal, 'kcal' | 'proteinG' | 'fatG' | 'carbG' | 'fiberG' | 'waterMl'>, reason: string, source: NutritionGoal['source'] = 'manual'): Promise<NutritionGoal> {
    const prev = await this.goalFor(date);
    const goal: NutritionGoal = { ...prev, ...values, id: uid('goal-'), from: date, source, reason, createdAt: undefined, updatedAt: undefined };
    await this.db.put('nutritionGoals', goal);
    return goal;
  }

  // ---------------------------------------------------------------- peso e corpo
  async weights(): Promise<WeightEntry[]> {
    return (await this.db.getAll<WeightEntry>('weights')).sort((a, b) => a.ts - b.ts);
  }
  async currentWeight(): Promise<number> {
    const w = await this.weights();
    if (w.length) {
      const last = w[w.length - 1];
      const recent = w.filter((x) => x.date >= addDays(last.date, -6));
      return round(mean(recent.map((x) => x.kg)) ?? last.kg, 1);
    }
    return (await this.profile()).weightKg;
  }
  async addWeight(kg: number, date: ISODate = today(), source: Source = 'manual', ts = Date.now(), externalId?: string): Promise<WeightEntry> {
    if (!(kg >= 30 && kg <= 300)) throw new Error('Peso fora do intervalo válido (30–300 kg).');
    const e: WeightEntry = { id: externalId ? `w-${externalId}` : uid('w-'), date, ts, kg: round(kg, 2), source, externalId };
    return this.db.put('weights', e);
  }
  async addMeasurement(m: Omit<BodyMeasurement, 'id'>): Promise<BodyMeasurement> {
    for (const [k, v] of Object.entries(m)) if (typeof v === 'number' && (v < 0 || v > 300)) throw new Error(`Valor inválido: ${k}`);
    if (m.bodyFatPct != null && (m.bodyFatPct < 2 || m.bodyFatPct > 60)) throw new Error('Percentual de gordura inválido.');
    return this.db.put('measurements', { ...m, id: uid('bm-') });
  }
  async addPhoto(date: ISODate, pose: ProgressPhoto['pose'], blob: Blob): Promise<ProgressPhoto> {
    return this.db.put('photos', { id: uid('ph-'), date, pose, blob, mime: blob.type || 'image/jpeg' });
  }

  // ---------------------------------------------------------------- alimentação
  async dayEntries(date: ISODate): Promise<MealEntry[]> {
    return (await this.db.byIndex<MealEntry>('mealEntries', 'date', date)).sort((a, b) => a.ts - b.ts);
  }

  async ensureMeal(date: ISODate, slot: MealSlot, time?: HHMM, photoId?: string): Promise<Meal> {
    const id = `meal-${date}-${slot}`;
    const existing = await this.db.get<Meal>('meals', id);
    if (existing) {
      if (photoId && !existing.photoId) return this.db.put('meals', { ...existing, photoId });
      return existing;
    }
    return this.db.put('meals', { id, date, slot, time, photoId });
  }

  async addFood(i: AddFoodInput): Promise<MealEntry> {
    if (!(i.grams > 0 && i.grams <= 3000)) throw new Error('Quantidade inválida (1–3000 g).');
    const ts = i.ts ?? Date.now();
    const meal = await this.ensureMeal(i.date, i.slot, timeOf(ts), i.photoId);
    const n = nutrientsFor(i.food, i.grams);
    const entry: MealEntry = {
      id: uid('me-'), date: i.date, slot: i.slot, mealId: meal.id, foodId: i.food.id, foodName: i.food.name, grams: round(i.grams, 1),
      measureLabel: i.measureLabel, kcal: n.kcal, protein: n.protein, fat: n.fat, carbs: n.carbs, fiber: n.fiber,
      source: i.source ?? 'manual', dataSource: i.food.source, uncertain: !!i.uncertain || n.incomplete || !i.food.verified, ts,
    };
    await this.db.put('mealEntries', entry);
    await this.afterFoodLogged(entry);
    return entry;
  }

  /** Efeitos colaterais: desconto da despensa e memória local. */
  private async afterFoodLogged(entry: MealEntry) {
    const s = await this.settings();
    if (s.autopilot['compras']?.enabled !== false) {
      const pantry = await this.db.getAll<PantryItem>('pantry');
      const { updated } = applyDeduction(pantry, entry);
      if (updated) await this.db.put('pantry', updated);
    }
    if (s.memoryEnabled && s.autopilot['memoria']?.enabled !== false) {
      const mem = await this.db.getAll<MemoryItem>('memory');
      const learned = learnFromMeal(mem, entry);
      await this.db.putMany('memory', learned, { silent: true });
    }
  }

  async deleteEntry(id: string): Promise<void> {
    await this.db.delete('mealEntries', id);
  }

  async updateEntryGrams(id: string, grams: number): Promise<void> {
    const e = await this.db.get<MealEntry>('mealEntries', id);
    if (!e) return;
    const food = this.foodMap.get(e.foodId);
    if (!food) throw new Error('Alimento não encontrado na base.');
    const n = nutrientsFor(food, grams);
    await this.db.put('mealEntries', { ...e, grams, kcal: n.kcal, protein: n.protein, fat: n.fat, carbs: n.carbs, fiber: n.fiber });
  }

  async saveCustomFood(f: Food): Promise<Food> {
    const saved = await this.db.put('foods', f);
    await this.reloadFoods();
    return saved;
  }

  async toggleFavorite(food: Food): Promise<void> {
    const existing = await this.db.get<Food>('foods', food.id);
    if (food.source === 'TACO') {
      if (existing) await this.db.delete('foods', food.id);
      else await this.db.put('foods', { ...food, favorite: true });
    } else if (existing) await this.db.put('foods', { ...existing, favorite: !existing.favorite });
    await this.reloadFoods();
  }

  supplementAsFood(s: Supplement): Food | null {
    if (s.kcalPerServing == null || !s.servingG) return null;
    const k = 100 / s.servingG;
    return {
      id: `supfood-${s.id}`, name: s.name, category: 'Suplementos', source: 'suplemento', kcal: round(s.kcalPerServing * k), protein: s.proteinPerServing != null ? round(s.proteinPerServing * k, 1) : null,
      carbs: s.carbsPerServing != null ? round(s.carbsPerServing * k, 1) : null, fat: s.fatPerServing != null ? round(s.fatPerServing * k, 1) : null, fiber: 0, sodium: null,
      measures: [{ n: 'porção', g: s.servingG, d: 'cadastro do usuário (rótulo)' }], verified: false, license: 'Informado pelo usuário a partir do rótulo',
    };
  }

  // ---------------------------------------------------------------- água/sono/fome/humor/passos
  async addWater(ml: number, date: ISODate = today(), source: Source = 'manual', ts = Date.now(), externalId?: string): Promise<WaterEntry> {
    if (!(ml > 0 && ml <= 5000)) throw new Error('Quantidade de água inválida.');
    return this.db.put('water', { id: externalId ? `wa-${externalId}` : uid('wa-'), date, ts, ml: Math.round(ml), source, externalId });
  }
  async dayWater(date: ISODate): Promise<number> {
    return (await this.db.byIndex<WaterEntry>('water', 'date', date)).reduce((a, w) => a + w.ml, 0);
  }
  async addSleep(e: Omit<SleepEntry, 'id'> & { id?: string }): Promise<SleepEntry> {
    if (!(e.hours > 0 && e.hours <= 16)) throw new Error('Horas de sono inválidas.');
    return this.db.put('sleep', { ...e, id: e.id ?? `sl-${e.date}-${e.source}` });
  }
  async addHunger(e: Omit<HungerEntry, 'id' | 'ts'> & { ts?: number }): Promise<HungerEntry> {
    return this.db.put('hunger', { ...e, ts: e.ts ?? Date.now(), id: uid('hu-') });
  }
  async addMood(e: Omit<MoodEntry, 'id' | 'ts'> & { ts?: number }): Promise<MoodEntry> {
    return this.db.put('mood', { ...e, ts: e.ts ?? Date.now(), id: uid('mo-') });
  }
  async setActivity(date: ISODate, patch: Partial<ActivityEntry>, source: Source = 'manual'): Promise<ActivityEntry> {
    const id = `act-${date}-${source}`;
    const cur = await this.db.get<ActivityEntry>('activity', id);
    return this.db.put('activity', { ...(cur ?? { id, date, source }), ...patch, id, date, source });
  }
  async daySteps(date: ISODate): Promise<number | null> {
    const list = await this.db.byIndex<ActivityEntry>('activity', 'date', date);
    const vals = list.map((a) => a.steps).filter((s): s is number => s != null);
    return vals.length ? Math.max(...vals) : null; // maior fonte (evita somar duplicatas)
  }

  // ---------------------------------------------------------------- medicamentos/suplementos
  async logMedication(medicationId: string, date: ISODate, time: HHMM, status: MedicationLog['status']): Promise<void> {
    const id = `ml-${medicationId}-${date}-${time}`;
    await this.db.put<MedicationLog>('medicationLogs', { id, medicationId, date, time, status, ts: Date.now() });
    if (status === 'tomado') {
      const med = await this.db.get<Medication>('medications', medicationId);
      if (med?.stock != null) await this.db.put('medications', { ...med, stock: Math.max(0, med.stock - 1) });
    }
  }
  async undoMedication(medicationId: string, date: ISODate, time: HHMM): Promise<void> {
    await this.db.delete('medicationLogs', `ml-${medicationId}-${date}-${time}`);
  }
  async logSupplement(supplementId: string, date: ISODate, time: HHMM, status: SupplementLog['status']): Promise<void> {
    await this.db.put<SupplementLog>('supplementLogs', { id: `sl-${supplementId}-${date}-${time}`, supplementId, date, time, status, ts: Date.now() });
    const sup = await this.db.get<Supplement>('supplements', supplementId);
    if (status === 'tomado' && sup?.stock != null) await this.db.put('supplements', { ...sup, stock: Math.max(0, sup.stock - 1) });
  }

  async doseStatus(date: ISODate): Promise<{ meds: DoseStatus[]; sups: DoseStatus[]; medications: Medication[]; supplements: Supplement[] }> {
    const medications = (await this.db.getAll<Medication>('medications')).filter((m) => m.active);
    const supplements = (await this.db.getAll<Supplement>('supplements')).filter((s) => s.active);
    const mlogs = await this.db.byIndex<MedicationLog>('medicationLogs', 'date', date);
    const slogs = await this.db.byIndex<SupplementLog>('supplementLogs', 'date', date);
    const meds = medications.flatMap((m) => m.times.map((t) => {
      const l = mlogs.find((x) => x.medicationId === m.id && x.time === t);
      return { id: m.id, name: m.name, time: t, taken: l?.status === 'tomado', skipped: l?.status === 'pulado' };
    }));
    const sups = supplements.flatMap((s) => (s.times.length ? s.times : ['—']).map((t) => {
      const l = slogs.find((x) => x.supplementId === s.id && x.time === t);
      return { id: s.id, name: s.name, time: t, taken: l?.status === 'tomado', skipped: l?.status === 'pulado' };
    }));
    return { meds: meds.sort((a, b) => a.time.localeCompare(b.time)), sups, medications, supplements };
  }

  // ---------------------------------------------------------------- treino
  async activePlan(): Promise<WorkoutPlan | undefined> {
    return (await this.db.getAll<WorkoutPlan>('workoutPlans')).find((p) => p.active);
  }
  async sessionsOn(date: ISODate): Promise<WorkoutSession[]> {
    return this.db.byIndex<WorkoutSession>('workoutSessions', 'date', date);
  }
  async startSession(plan: WorkoutPlan, dayKey: string, date: ISODate = today()): Promise<WorkoutSession> {
    const day = plan.days.find((d) => d.key === dayKey);
    if (!day) throw new Error('Dia de treino não encontrado.');
    const existing = (await this.sessionsOn(date)).find((s) => s.dayKey === dayKey && s.status === 'em-andamento');
    if (existing) return existing;
    return this.db.put<WorkoutSession>('workoutSessions', { id: uid('ws-'), date, planId: plan.id, dayKey, title: day.title, startedAt: Date.now(), status: 'em-andamento' });
  }
  async logSet(s: Omit<ExerciseSet, 'id' | 'ts'> & { id?: string }): Promise<ExerciseSet> {
    if (s.reps < 0 || s.reps > 200 || s.loadKg < 0 || s.loadKg > 1000) throw new Error('Série com valores inválidos.');
    return this.db.put('exerciseSets', { ...s, id: s.id ?? uid('set-'), ts: Date.now() });
  }
  async setsOf(sessionId: string): Promise<ExerciseSet[]> {
    return (await this.db.byIndex<ExerciseSet>('exerciseSets', 'sessionId', sessionId)).sort((a, b) => a.ts - b.ts);
  }
  /** Séries da última sessão concluída anterior em que o exercício apareceu. */
  async lastSetsFor(exerciseId: string, excludeSessionId?: string): Promise<ExerciseSet[]> {
    const all = (await this.db.byIndex<ExerciseSet>('exerciseSets', 'exerciseId', exerciseId)).filter((s) => s.sessionId !== excludeSessionId);
    if (!all.length) return [];
    const lastSession = all.sort((a, b) => b.ts - a.ts)[0].sessionId;
    return all.filter((s) => s.sessionId === lastSession).sort((a, b) => a.setIndex - b.setIndex);
  }
  async finishSession(id: string, patch: Partial<WorkoutSession>): Promise<WorkoutSession> {
    const s = await this.db.get<WorkoutSession>('workoutSessions', id);
    if (!s) throw new Error('Sessão não encontrada.');
    const sets = await this.setsOf(id);
    const status = patch.status ?? (sets.some((x) => x.completed) ? 'concluido' : 'cancelado');
    return this.db.put('workoutSessions', { ...s, ...patch, status, endedAt: Date.now() });
  }

  // ---------------------------------------------------------------- corrida
  async runningPlan(): Promise<RunningPlan> {
    const p = await this.db.get<RunningPlan>('runningPlans', 'run-plan');
    if (p) return p;
    const np: RunningPlan = { id: 'run-plan', startDate: today(), currentWeek: 1, history: [], active: true };
    await this.db.put('runningPlans', np);
    return np;
  }
  async saveRun(session: Omit<RunningSession, 'id'> & { id?: string }, route?: RunningRoute['points']): Promise<RunningSession> {
    const s = await this.db.put<RunningSession>('runningSessions', { ...session, id: session.id ?? uid('run-') });
    if (route?.length) await this.db.put<RunningRoute>('runningRoutes', { id: `route-${s.id}`, sessionId: s.id, points: route });
    return s;
  }

  // ---------------------------------------------------------------- contexto do dia
  async buildContext(date: ISODate = today(), now = new Date()): Promise<DayContext> {
    const [profile, settings, goal, entries, waterMl, weights] = await Promise.all([
      this.profile(), this.settings(), this.goalFor(date), this.dayEntries(date), this.dayWater(date), this.weights(),
    ]);
    const intake = dayIntake(entries);
    const rem = remaining(goal, intake);
    const eatenSlots = new Set(entries.map((e) => e.slot));
    const plan = await this.activePlan();
    const workoutDay = settings.routine.trainingDays.includes(weekday(date)) ? dayForDate(plan, date) : undefined;
    const sessions = await this.sessionsOn(date);
    const workoutSession = sessions.find((s) => s.status !== 'cancelado');
    const runPlan = await this.runningPlan();
    const runs = await this.db.byIndex<RunningSession>('runningSessions', 'date', date);
    const wd = weekday(date);
    const isRunDay = settings.routine.runDays.includes(wd);
    const isOptionalRunDay = settings.routine.optionalRunDay === wd;
    const sessionNo = isOptionalRunDay ? 3 : settings.routine.runDays.indexOf(wd) + 1;
    const sleepList = await this.db.byIndex<SleepEntry>('sleep', 'date', date);
    const sleep = sleepList.sort((a, b) => (a.source === 'manual' ? -1 : 1) - (b.source === 'manual' ? -1 : 1))[0];
    const hungerList = (await this.db.byIndex<HungerEntry>('hunger', 'date', date)).sort((a, b) => b.ts - a.ts);
    const moodList = (await this.db.byIndex<MoodEntry>('mood', 'date', date)).sort((a, b) => b.ts - a.ts);
    const doses = await this.doseStatus(date);
    const pantry = await this.db.getAll<PantryItem>('pantry');
    const reports = await this.db.getAll<WeeklyReport>('weeklyReports');
    const pendingProposals = reports.reduce((a, r) => a + r.proposals.filter((p) => p.status === 'pendente' && p.requiresConfirmation).length, 0);
    const dayWeights = weights.filter((w) => w.date === date);
    const wp = weights.map((w) => ({ date: w.date, value: w.kg }));
    const ma = movingAverage(wp, 7);
    const currentWeight = ma.length ? ma[ma.length - 1].value : profile.weightKg;
    const recentSets = (await this.db.range<ExerciseSet>('exerciseSets', 'date', addDays(date, -3), date)).filter((s) => s.pain);
    const yesterdaySessions = await this.db.range<WorkoutSession>('workoutSessions', 'date', addDays(date, -2), date);
    const nm = nowMinutes(now);
    const upcoming = date === today(now) ? redistribute(settings.mealSlots, eatenSlots, rem.kcal, nm) : [];
    const next = upcoming.find((u) => hhmmToMinutes(u.time) >= nm - 30) ?? null;
    const optionalRunAllowed = isOptionalRunDay;
    return {
      date, now, profile, settings, goal, intake, remaining: rem, mealsLogged: eatenSlots.size, eatenSlots,
      waterMl, waterGoal: goal.waterMl,
      weightToday: dayWeights.length ? dayWeights[dayWeights.length - 1].kg : null,
      weightAvg7: ma.length ? ma[ma.length - 1].value : null,
      currentWeight,
      weightForecast: weights.length ? forecast(wp, { target: profile.targetWeightKg }) : null,
      workoutDay, workoutSession,
      isRunDay, isOptionalRunDay,
      runWorkout: isRunDay || optionalRunAllowed ? runWorkout(runPlan.currentWeek, Math.max(1, sessionNo)) : null,
      runToday: runs[0],
      sleep, hunger: hungerList[0], mood: moodList[0],
      meds: doses.meds, supplements: doses.sups, medications: doses.medications, supplementList: doses.supplements,
      nextMeal: next ? { slot: next.slot, label: next.label, time: next.time, kcal: next.kcal } : null,
      journey: journeyState(profile.cycleStart, date, profile.cycleDays),
      recovery: recoveryState({
        sleepHours: sleep?.hours, energy: moodList[0]?.energy, soreness: moodList[0]?.soreness, stress: moodList[0]?.stress,
        painReported: recentSets.length > 0, recentRpe: mean(yesterdaySessions.map((s) => s.rpe)),
      }),
      pendingProposals,
      lowStock: lowStock(pantry),
      steps: await this.daySteps(date),
      weather: this.weather,
    };
  }

  // ---------------------------------------------------------------- resumo diário
  async computeSummary(date: ISODate): Promise<DailySummary> {
    const settings = await this.settings();
    const [goal, entries, waterMl, weights, sessions, runs, sleep, hunger, mood, doses, steps] = await Promise.all([
      this.goalFor(date), this.dayEntries(date), this.dayWater(date), this.db.byIndex<WeightEntry>('weights', 'date', date),
      this.sessionsOn(date), this.db.byIndex<RunningSession>('runningSessions', 'date', date), this.db.byIndex<SleepEntry>('sleep', 'date', date),
      this.db.byIndex<HungerEntry>('hunger', 'date', date), this.db.byIndex<MoodEntry>('mood', 'date', date), this.doseStatus(date), this.daySteps(date),
    ]);
    const intake = dayIntake(entries);
    const plan = await this.activePlan();
    const planned = settings.routine.trainingDays.includes(weekday(date)) && !!dayForDate(plan, date);
    const base = {
      kcal: intake.kcal, protein: intake.protein, fat: intake.fat, carbs: intake.carbs, fiber: intake.fiber, waterMl,
      goalKcal: goal.kcal, goalProtein: goal.proteinG, goalWater: goal.waterMl,
      workoutPlanned: planned, workoutDone: sessions.some((s) => s.status === 'concluido' || s.status === 'parcial'),
      mealsLogged: new Set(entries.map((e) => e.slot)).size,
      medsPlanned: doses.meds.length, medsTaken: doses.meds.filter((m) => m.taken).length,
    };
    const summary: DailySummary = {
      id: date, date, ...base,
      fat: intake.fat,
      weightKg: weights.length ? round(mean(weights.map((w) => w.kg))!, 2) : undefined,
      steps: steps ?? undefined,
      runDone: runs.length > 0,
      runDistanceM: runs.reduce((a, r) => a + r.distanceM, 0),
      sleepHours: sleep.length ? Math.max(...sleep.map((s) => s.hours)) : undefined,
      hungerAvg: hunger.length ? round(mean(hunger.map((h) => h.hunger))!, 1) : undefined,
      energyAvg: mood.some((m) => m.energy != null) ? round(mean(mood.map((m) => m.energy))!, 1) : undefined,
      stressAvg: mood.some((m) => m.stress != null) ? round(mean(mood.map((m) => m.stress))!, 1) : undefined,
      adherence: dayAdherence(base),
      computedAt: Date.now(),
    };
    await this.db.put('dailySummaries', summary, { silent: true });
    return summary;
  }

  async summaries(from: ISODate, to: ISODate): Promise<DailySummary[]> {
    return (await this.db.range<DailySummary>('dailySummaries', 'date', from, to)).sort((a, b) => a.date.localeCompare(b.date));
  }

  /** Garante resumos para os últimos N dias (recalcula os ausentes ou de hoje). */
  async ensureSummaries(end: ISODate, n: number): Promise<DailySummary[]> {
    const days = lastNDays(end, n);
    const existing = new Map((await this.summaries(days[0], end)).map((s) => [s.date, s]));
    const profile = await this.profile();
    const out: DailySummary[] = [];
    for (const d of days) {
      if (d < profile.cycleStart && !existing.has(d)) continue;
      const s = existing.get(d);
      out.push(!s || d >= addDays(end, -1) ? await this.computeSummary(d) : s);
    }
    return out;
  }

  // ---------------------------------------------------------------- despensa/compras
  async savePantry(item: Omit<PantryItem, 'id'> & { id?: string }): Promise<PantryItem> {
    if (item.qty < 0) throw new Error('Quantidade não pode ser negativa.');
    return this.db.put('pantry', { ...item, id: item.id ?? uid('pa-') });
  }
  async saveShoppingList(l: ShoppingList): Promise<ShoppingList> {
    return this.db.put('shoppingLists', l);
  }
  /** Só adiciona à despensa o que o usuário marcou como comprado e confirmou. */
  async addPurchasedToPantry(list: ShoppingList): Promise<number> {
    const pantry = await this.db.getAll<PantryItem>('pantry');
    let n = 0;
    for (const it of list.items.filter((i) => i.checked)) {
      const p = pantry.find((x) => (it.foodId && x.foodId === it.foodId) || x.name === it.name);
      if (p) await this.db.put('pantry', { ...p, qty: round(p.qty + (p.unit === it.unit ? it.qty : 0), 1) });
      else await this.db.put<PantryItem>('pantry', { id: uid('pa-'), name: it.name, foodId: it.foodId, qty: it.qty, unit: it.unit, lowAt: it.unit === 'un' ? 2 : 200, category: it.category, pricePerUnit: it.price });
      n++;
    }
    await this.db.put('shoppingLists', { ...list, status: 'concluida' });
    return n;
  }

  async recipes(): Promise<Recipe[]> {
    return this.db.getAll<Recipe>('recipes');
  }

  // ---------------------------------------------------------------- relatórios/autopilot
  async lastRun(task: string): Promise<AutopilotRun | undefined> {
    const runs = await this.db.byIndex<AutopilotRun>('autopilotRuns', 'task', task);
    return runs.sort((a, b) => b.ts - a.ts)[0];
  }
  async recordRun(r: Omit<AutopilotRun, 'id'>): Promise<void> {
    await this.db.put('autopilotRuns', { ...r, id: uid('run-') }, { silent: true });
    // poda: mantém 50 execuções por tarefa
    const runs = (await this.db.byIndex<AutopilotRun>('autopilotRuns', 'task', r.task)).sort((a, b) => b.ts - a.ts);
    if (runs.length > 50) await this.db.deleteMany('autopilotRuns', runs.slice(50).map((x) => x.id));
  }

  async unlock(key: string, title: string, description: string, date: ISODate): Promise<boolean> {
    const exists = (await this.db.byIndex<Achievement>('achievements', 'key', key)).length > 0;
    if (exists) return false;
    await this.db.put<Achievement>('achievements', { id: uid('ach-'), key, title, description, date });
    return true;
  }

  async habits(): Promise<Habit[]> {
    return this.db.getAll<Habit>('habits');
  }

  // ---------------------------------------------------------------- sincronização (dedupe)
  async seenSync(key: string): Promise<boolean> {
    return !!(await this.db.get<SyncRecord>('syncRecords', key));
  }
  async markSync(keys: { key: string; kind: string }[]): Promise<void> {
    await this.db.putMany('syncRecords', keys.map((k) => ({ id: k.key, key: k.key, kind: k.kind, ts: Date.now() })), { silent: true });
  }

  // ---------------------------------------------------------------- backup/exportação
  async exportBackup(appVersion: string, password?: string): Promise<{ blob: Blob; filename: string }> {
    const dump = await this.db.dump();
    // fotos: Blob -> data URL
    const photos = (dump.photos ?? []) as ProgressPhoto[];
    dump.photos = await Promise.all(photos.map(async (p) => ({ ...p, blob: await blobToDataURL(p.blob) })));
    delete dump.logs;
    const body = { format: 'forge-backup', version: 1, app: appVersion, schema: DB_VERSION, exportedAt: new Date().toISOString(), data: dump };
    const json = JSON.stringify(body);
    const checksum = await sha256Hex(json);
    const payload = { ...body, checksum };
    const stamp = today();
    if (password) {
      const encd = await encryptJSON(payload, password);
      return { blob: new Blob([JSON.stringify(encd)], { type: 'application/json' }), filename: `forge-backup-${stamp}.forge.enc.json` };
    }
    return { blob: new Blob([JSON.stringify(payload)], { type: 'application/json' }), filename: `forge-backup-${stamp}.forge.json` };
  }

  async importBackup(text: string, password?: string): Promise<{ records: number }> {
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('Arquivo inválido (não é JSON).');
    }
    if (parsed?.format === 'forge-backup-encrypted') {
      if (!password) throw new Error('Este backup é criptografado: informe a senha.');
      parsed = await decryptJSON(parsed as EncryptedBackup, password);
    }
    if (parsed?.format !== 'forge-backup' || typeof parsed.data !== 'object') throw new Error('Arquivo não é um backup do FORGE.');
    if (parsed.schema > DB_VERSION) throw new Error('Backup criado por uma versão mais nova do FORGE. Atualize o app.');
    const { checksum, ...body } = parsed;
    if (checksum) {
      const actual = await sha256Hex(JSON.stringify(body));
      if (actual !== checksum) throw new Error('Falha de integridade: o arquivo foi alterado ou está corrompido.');
    }
    const data: Record<string, unknown[]> = {};
    let records = 0;
    for (const name of STORE_NAMES) {
      const arr = parsed.data[name];
      if (arr == null) continue;
      if (!Array.isArray(arr)) throw new Error(`Seção inválida no backup: ${name}`);
      for (const r of arr) if (!r || typeof r.id !== 'string') throw new Error(`Registro sem id em ${name}.`);
      data[name] = arr;
      records += arr.length;
    }
    data.photos = await Promise.all(((data.photos ?? []) as any[]).map(async (p) => ({ ...p, blob: typeof p.blob === 'string' ? await dataURLToBlob(p.blob) : p.blob })));
    await saveSnapshot('pre-restauracao', await this.db.dump(), 5);
    await this.db.restore(data);
    await this.reloadFoods();
    log('info', 'backup.restored');
    return { records };
  }

  async exportStoreRows(store: StoreName): Promise<Record<string, unknown>[]> {
    const rows = await this.db.getAll<Record<string, unknown>>(store);
    return rows.map((r) => {
      const { blob: _b, ...rest } = r as any;
      return rest;
    });
  }

  async wipeAll(): Promise<void> {
    await this.db.wipe();
    this.customFoods = [];
    await this.reloadFoods();
    log('info', 'data.wiped');
  }

  // ---------------------------------------------------------------- integridade
  async integrityCheck(repair: boolean): Promise<string[]> {
    const issues: string[] = [];
    const entries = await this.db.getAll<MealEntry>('mealEntries');
    const meals = new Set((await this.db.getAll<Meal>('meals')).map((m) => m.id));
    for (const e of entries) {
      if (!meals.has(e.mealId)) {
        issues.push(`Registro de refeição sem refeição associada (${e.date}).`);
        if (repair) await this.ensureMeal(e.date, e.slot);
      }
      if (!(e.grams > 0) || e.kcal < 0) {
        issues.push(`Registro com quantidade inválida (${e.date}).`);
        if (repair) await this.db.delete('mealEntries', e.id);
      }
    }
    const sessions = new Set((await this.db.getAll<WorkoutSession>('workoutSessions')).map((s) => s.id));
    const orphanSets = (await this.db.getAll<ExerciseSet>('exerciseSets')).filter((s) => !sessions.has(s.sessionId));
    if (orphanSets.length) {
      issues.push(`${orphanSets.length} série(s) sem sessão de treino.`);
      if (repair) await this.db.deleteMany('exerciseSets', orphanSets.map((s) => s.id));
    }
    const weights = await this.db.getAll<WeightEntry>('weights');
    const seen = new Map<string, string>();
    for (const w of weights) {
      if (!w.externalId) continue;
      if (seen.has(w.externalId)) {
        issues.push('Pesagem importada em duplicidade.');
        if (repair) await this.db.delete('weights', w.id);
      } else seen.set(w.externalId, w.id);
    }
    if (!(await this.db.get('settings', 'settings'))) {
      issues.push('Configurações ausentes.');
      if (repair) await this.db.put('settings', defaultSettings());
    }
    if (!(await this.db.get('profile', 'me'))) {
      issues.push('Perfil ausente.');
      if (repair) await this.db.put('profile', defaultProfile());
    }
    if (this.tacoFoods.length && this.tacoMeta && this.tacoFoods.length !== this.tacoMeta.count) issues.push('Base TACO incompleta no cache — recarregue o app com internet.');
    if (!this.tacoFoods.length) issues.push('Base TACO não carregada.');
    return issues;
  }

  async daysSinceStart(date: ISODate = today()): Promise<number> {
    const p = await this.profile();
    return diffDays(date, p.cycleStart);
  }

  async latestReport(kind: WeeklyReport['kind']): Promise<WeeklyReport | undefined> {
    return (await this.db.getAll<WeeklyReport>('weeklyReports')).filter((r) => r.kind === kind).sort((a, b) => b.weekStart.localeCompare(a.weekStart))[0];
  }
}

export function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export async function dataURLToBlob(url: string): Promise<Blob> {
  const m = url.match(/^data:([^;]+);base64,(.*)$/);
  if (!m) throw new Error('Imagem inválida no backup.');
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] });
}
