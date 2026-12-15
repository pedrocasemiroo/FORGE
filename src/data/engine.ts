import type { Repo } from './repo';
import type { StoreName } from './db';
import { saveSnapshot } from './db';
import { log, errorMessage } from './log';
import { uid } from './uid';
import type {
  AutopilotRun, DailySummary, ExerciseSet, ISODate, MemoryItem, MoodEntry, PantryItem, RunningSession, ShoppingList, WeeklyReport, WorkoutSession,
} from '../core/types';
import { TASKS, isDue, policy, type TaskDef } from '../core/autopilot';
import type { AutopilotTaskKey } from '../core/defaults';
import { addDays, diffDays, formatShortDate, today, weekStart, weekday } from '../core/dates';
import { hydrationTarget, adaptiveMessage } from '../core/nutrition';
import { adaptRunPlan, runWorkout } from '../core/running';
import { bestE1rmBySession, detectStagnation, reorganizeMissed, shouldDeload } from '../core/training';
import { weeklyReview } from '../core/review';
import { averageStrengthChange, monthRange, periodReport, reportToWeekly } from '../core/reports';
import { morningBriefing, nightReview, type BriefSection } from '../core/briefing';
import { dailyReminders, type Reminder } from '../core/reminders';
import { planWeek } from '../core/mealplan';
import { buildShoppingList } from '../core/pantry';
import { frequentFoods } from '../core/memory';
import { mean } from '../core/trends';
import { fmt } from '../core/units';
import { processHealthInbox } from '../services/healthSync';

export interface PendingAction {
  id: string;
  task: AutopilotTaskKey;
  title: string;
  justification: string;
  kind: 'run-week' | 'deload' | 'water' | 'workout-move';
  payload: Record<string, unknown>;
  createdAt: number;
  status: 'pendente' | 'aprovada' | 'rejeitada' | 'aplicada';
  risk: 'baixo' | 'medio' | 'alto';
}

type Listener = () => void;

/**
 * FORGE Intelligence Engine: ouve eventos de escrita do banco, recalcula resumos diários,
 * conquistas e dispara o Autopilot quando o app está ativo. Nada roda com o app fechado
 * (limitação da plataforma web/iOS); ao abrir, tudo é atualizado automaticamente.
 */
export class Engine {
  revision = 0;
  private listeners = new Set<Listener>();
  private dirtyDates = new Set<ISODate>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  constructor(public repo: Repo) {}

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  bump() {
    this.revision++;
    for (const l of this.listeners) l();
  }

  start() {
    this.repo.db.onChange((store, ids, op) => this.onDbChange(store, ids, op));
  }

  private onDbChange(store: StoreName, _ids: string[], _op: string) {
    if (store === 'dailySummaries' || store === 'autopilotRuns' || store === 'logs' || store === 'syncRecords') return;
    const dated: StoreName[] = ['mealEntries', 'water', 'weights', 'workoutSessions', 'exerciseSets', 'runningSessions', 'sleep', 'hunger', 'mood', 'activity', 'medicationLogs', 'supplementLogs'];
    if (dated.includes(store)) this.dirtyDates.add(today());
    if (store === 'nutritionGoals' || store === 'settings') this.dirtyDates.add(today());
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 250);
    this.bump();
  }

  /** Marca uma data passada para recálculo (ex.: registro retroativo). */
  touch(date: ISODate) {
    this.dirtyDates.add(date);
  }

  async flush() {
    const dates = [...this.dirtyDates];
    this.dirtyDates.clear();
    for (const d of dates) {
      try {
        await this.repo.computeSummary(d);
      } catch (e) {
        log('error', 'engine.summary', errorMessage(e));
      }
    }
    try {
      await this.checkAchievements(today());
    } catch (e) {
      log('warn', 'engine.achievements', errorMessage(e));
    }
    this.bump();
  }

  // ------------------------------------------------------------------ conquistas (sem punição)
  async checkAchievements(date: ISODate) {
    const sums = await this.repo.summaries(addDays(date, -13), date);
    const unlocked: string[] = [];
    const u = async (key: string, title: string, desc: string) => {
      if (await this.repo.unlock(key, title, desc, date)) unlocked.push(title);
    };
    if (sums.some((s) => s.mealsLogged > 0)) await u('primeiro-registro', 'Primeiro registro', 'Você registrou sua primeira refeição.');
    if (sums.some((s) => s.workoutDone)) await u('primeiro-treino', 'Primeiro treino', 'Primeira sessão de musculação concluída.');
    if (sums.some((s) => s.runDone)) await u('primeira-corrida', 'Primeira corrida', 'Primeira sessão de caminhada/corrida registrada.');
    if (sums.some((s) => s.waterMl >= s.goalWater && s.goalWater > 0)) await u('agua-meta', 'Hidratado', 'Meta de água do dia atingida.');
    const streak = (pred: (s: DailySummary) => boolean) => {
      let n = 0;
      for (const s of [...sums].reverse()) {
        if (pred(s)) n++;
        else break;
      }
      return n;
    };
    if (streak((s) => s.waterMl >= s.goalWater) >= 5) await u('agua-5', '5 dias hidratado', 'Meta de água em 5 dias seguidos.');
    if (sums.filter((s) => s.protein >= s.goalProtein * 0.95).length >= 5) await u('proteina-5', 'Proteína em dia', 'Meta de proteína em 5 dias nas últimas 2 semanas.');
    const workouts = (await this.repo.db.getAll<WorkoutSession>('workoutSessions')).filter((s) => s.status === 'concluido').length;
    if (workouts >= 10) await u('treinos-10', '10 treinos', 'Dez sessões de musculação concluídas.');
    if (workouts >= 25) await u('treinos-25', '25 treinos', 'Vinte e cinco sessões concluídas.');
    const day = await this.repo.daysSinceStart(date);
    if (day >= 14) await u('fase-adaptacao', 'Adaptação concluída', 'Duas semanas de jornada.');
    if (day >= 30) await u('metade', 'Metade da jornada', '30 dias de FORGE.');
    if (day >= 59) await u('ciclo-completo', 'Ciclo de 60 dias', 'Você completou o ciclo. Hora da revisão completa.');
    return unlocked;
  }

  // ------------------------------------------------------------------ Autopilot
  async runAutopilot(trigger: 'abertura' | 'intervalo' | 'manual', only?: AutopilotTaskKey): Promise<AutopilotRun[]> {
    if (this.running) return [];
    this.running = true;
    const results: AutopilotRun[] = [];
    try {
      const settings = await this.repo.settings();
      const now = new Date();
      for (const def of TASKS) {
        if (only && def.key !== only) continue;
        const cfg = settings.autopilot[def.key];
        if (!only && (cfg?.enabled === false || cfg?.paused)) continue;
        const last = await this.repo.lastRun(def.key);
        if (!only && !isDue(def, last, now)) continue;
        const run = await this.execute(def, trigger);
        results.push(run);
      }
    } finally {
      this.running = false;
      this.bump();
    }
    return results;
  }

  private async execute(def: TaskDef, trigger: string): Promise<AutopilotRun> {
    const ts = Date.now();
    try {
      const out = await this.handlers[def.key](def);
      const run: AutopilotRun = { id: uid('ar-'), task: def.key, ts, status: out.status ?? 'sucesso', result: out.result, justification: `${out.justification} (gatilho: ${trigger})` };
      await this.repo.recordRun(run);
      return run;
    } catch (e) {
      const run: AutopilotRun = { id: uid('ar-'), task: def.key, ts, status: 'erro', result: 'Falhou', justification: `gatilho: ${trigger}`, error: errorMessage(e) };
      await this.repo.recordRun(run);
      log('error', `autopilot.${def.key}`, errorMessage(e));
      return run;
    }
  }

  // ------------------------------------------------------------------ ações pendentes
  async pendingActions(): Promise<PendingAction[]> {
    return ((await this.repo.db.get<{ id: string; value: PendingAction[] }>('kv', 'actions'))?.value ?? []).filter((a) => a.status === 'pendente');
  }
  private async allActions(): Promise<PendingAction[]> {
    return (await this.repo.db.get<{ id: string; value: PendingAction[] }>('kv', 'actions'))?.value ?? [];
  }
  private async saveActions(list: PendingAction[]) {
    await this.repo.db.put('kv', { id: 'actions', value: list.slice(-60) });
  }
  private async addAction(a: Omit<PendingAction, 'id' | 'createdAt' | 'status'>) {
    const list = await this.allActions();
    if (list.some((x) => x.status === 'pendente' && x.kind === a.kind)) {
      // substitui a pendência anterior do mesmo tipo
      for (const x of list) if (x.status === 'pendente' && x.kind === a.kind) x.status = 'rejeitada';
    }
    list.push({ ...a, id: uid('act-'), createdAt: Date.now(), status: 'pendente' });
    await this.saveActions(list);
  }

  async decideAction(id: string, approve: boolean): Promise<void> {
    const list = await this.allActions();
    const a = list.find((x) => x.id === id);
    if (!a || a.status !== 'pendente') return;
    if (approve) await this.applyAction(a);
    a.status = approve ? 'aprovada' : 'rejeitada';
    await this.saveActions(list);
    this.bump();
  }

  private async applyAction(a: PendingAction) {
    if (a.kind === 'run-week') {
      const plan = await this.repo.runningPlan();
      const to = Number(a.payload.to);
      await this.repo.db.put('runningPlans', { ...plan, currentWeek: to, history: [...plan.history, { date: today(), from: plan.currentWeek, to, reason: a.justification }] });
    } else if (a.kind === 'water') {
      const g = await this.repo.goalFor(today());
      await this.repo.setManualGoal(today(), { ...g, waterMl: Number(a.payload.to) }, a.justification, 'revisao-semanal');
    } else if (a.kind === 'deload') {
      const plan = await this.repo.activePlan();
      if (plan) await this.repo.db.put('workoutPlans', { ...plan, deloadUntil: addDays(today(), 6) });
    }
  }

  /** Aplica/Rejeita proposta da revisão semanal. */
  async decideProposal(reportId: string, proposalId: string, approve: boolean): Promise<void> {
    const r = await this.repo.db.get<WeeklyReport>('weeklyReports', reportId);
    if (!r) return;
    const p = r.proposals.find((x) => x.id === proposalId);
    if (!p || p.status !== 'pendente') return;
    if (approve && p.change) {
      const g = await this.repo.goalFor(today());
      const values = { ...g };
      if (p.change.field === 'kcal') {
        const delta = p.change.to - g.kcal;
        values.kcal = p.change.to;
        values.carbG = Math.max(0, Math.round(g.carbG + delta / 4)); // ajuste via carboidrato; proteína/gordura preservadas
      } else if (p.change.field === 'waterMl') values.waterMl = p.change.to;
      await this.repo.setManualGoal(today(), values, `Revisão semanal: ${p.title}. ${p.justification}`, 'revisao-semanal');
    }
    if (approve && p.area === 'recuperacao') {
      const plan = await this.repo.activePlan();
      if (plan) await this.repo.db.put('workoutPlans', { ...plan, deloadUntil: addDays(today(), 6) });
    }
    p.status = approve ? 'aprovada' : 'rejeitada';
    p.decidedAt = Date.now();
    await this.repo.db.put('weeklyReports', r);
    this.bump();
  }

  // ------------------------------------------------------------------ handlers
  private handlers: Record<AutopilotTaskKey, (def: TaskDef) => Promise<{ result: string; justification: string; status?: AutopilotRun['status'] }>> = {
    dieta: async () => {
      const c = await this.repo.buildContext();
      await this.repo.computeSummary(c.date);
      return { result: adaptiveMessage(c.remaining, c.now.getHours()), justification: `${c.mealsLogged} refeição(ões) registradas hoje; metas de ${fmt(c.goal.kcal)} kcal.` };
    },
    musculacao: async (def) => {
      const plan = await this.repo.activePlan();
      if (!plan) return { result: 'Sem plano ativo.', justification: '—', status: 'ignorada' };
      const d = today();
      const sessions = await this.repo.db.range<WorkoutSession>('workoutSessions', 'date', addDays(d, -13), d);
      const missed = reorganizeMissed(plan, sessions, d);
      const sets = await this.repo.db.range<ExerciseSet>('exerciseSets', 'date', addDays(d, -56), d);
      const exIds = [...new Set(plan.days.flatMap((x) => x.exercises.map((e) => e.exerciseId)))];
      const stagnated = exIds.filter((id) => detectStagnation(bestE1rmBySession(sets, id))).length;
      const ctx = await this.repo.buildContext(d);
      const lastWeek = sessions.filter((s) => s.date >= addDays(d, -7));
      const dl = shouldDeload({ weeksTraining: Math.floor(diffDays(d, plan.startedOn) / 7), avgRpeLastWeek: mean(lastWeek.map((s) => s.rpe)), recovery: ctx.recovery, stagnatedExercises: stagnated });
      await this.repo.db.put('kv', { id: 'training-advice', value: { date: d, missed: missed.suggestion, moveTo: missed.moveTo ?? null, stagnated, deload: dl } });
      if (dl.deload && !(plan.deloadUntil && plan.deloadUntil >= d)) {
        // intensidade/volume: SEMPRE com confirmação
        await this.addAction({ task: def.key, kind: 'deload', title: 'Semana de volume reduzido', justification: dl.reason, payload: {}, risk: 'alto' });
        return { result: 'Proposta de semana mais leve criada.', justification: dl.reason, status: 'pendente-aprovacao' };
      }
      return { result: missed.suggestion, justification: `${stagnated} exercício(s) sem melhora nas últimas sessões; recuperação ${ctx.recovery.level}.` };
    },
    corrida: async (def) => {
      const plan = await this.repo.runningPlan();
      const lastChange = plan.history.at(-1)?.date ?? plan.startDate;
      const runs = (await this.repo.db.getAll<RunningSession>('runningSessions')).filter((r) => r.date >= lastChange && r.week === plan.currentWeek);
      const a = adaptRunPlan(plan.currentWeek, runs);
      if (a.nextWeek === plan.currentWeek) return { result: `Semana ${plan.currentWeek} mantida.`, justification: a.reason };
      const settings = await this.repo.settings();
      const isIncrease = a.nextWeek > plan.currentWeek;
      const decision = isIncrease ? 'propor' : policy(settings.autonomy, 'medio');
      if (decision === 'executar') {
        await this.repo.db.put('runningPlans', { ...plan, currentWeek: a.nextWeek, history: [...plan.history, { date: today(), from: plan.currentWeek, to: a.nextWeek, reason: a.reason }] });
        return { result: `Plano ajustado: semana ${plan.currentWeek} → ${a.nextWeek}.`, justification: a.reason };
      }
      await this.addAction({ task: def.key, kind: 'run-week', title: `Corrida: semana ${plan.currentWeek} → ${a.nextWeek} (${runWorkout(a.nextWeek, 1).title})`, justification: a.reason, payload: { to: a.nextWeek }, risk: isIncrease ? 'alto' : 'medio' });
      return { result: 'Ajuste de corrida aguardando aprovação.', justification: a.reason, status: 'pendente-aprovacao' };
    },
    relatorios: async () => {
      const d = today();
      const profile = await this.repo.profile();
      await this.repo.ensureSummaries(d, 35);
      const produced: string[] = [];
      const data = await this.periodData(addDays(d, -62), d);
      // mensal (mês anterior) no início do mês
      const { start: mStart } = monthRange(d);
      const prevMonth = monthRange(addDays(mStart, -1));
      if (!(await this.repo.db.get('weeklyReports', `mensal-${prevMonth.start}`)) && prevMonth.end >= profile.cycleStart) {
        const r = periodReport('mensal', { ...data, start: prevMonth.start, end: prevMonth.end, targetWeight: profile.targetWeightKg });
        await this.repo.db.put('weeklyReports', reportToWeekly(r, prevMonth.start));
        produced.push('mensal');
      }
      const cycleEnd = addDays(profile.cycleStart, profile.cycleDays - 1);
      if (d > cycleEnd && !(await this.repo.db.get('weeklyReports', `ciclo-${profile.cycleStart}`))) {
        const r = periodReport('ciclo', { ...data, start: profile.cycleStart, end: cycleEnd, targetWeight: profile.targetWeightKg });
        await this.repo.db.put('weeklyReports', reportToWeekly(r, profile.cycleStart));
        produced.push('final do ciclo');
      }
      return { result: produced.length ? `Gerado(s): ${produced.join(', ')}.` : 'Relatórios diário/semanal atualizados (calculados na abertura).', justification: 'Resumos diários recalculados a partir dos registros.' };
    },
    'revisao-semanal': async () => {
      const d = today();
      const thisWeek = weekStart(d);
      const lastWeekEnd = addDays(thisWeek, -1);
      const lastWeekStart = addDays(thisWeek, -7);
      const profile = await this.repo.profile();
      if (lastWeekEnd < addDays(profile.cycleStart, 6)) return { result: 'Primeira revisão após 7 dias de uso.', justification: 'Dados insuficientes.', status: 'ignorada' };
      if (await this.repo.db.get('weeklyReports', `semanal-${lastWeekStart}`)) return { result: 'Revisão da semana já gerada.', justification: '—', status: 'ignorada' };
      const summaries = await this.repo.ensureSummaries(lastWeekEnd, 14);
      const weights = (await this.repo.weights()).map((w) => ({ date: w.date, value: w.kg }));
      const waist = (await this.repo.db.getAll<any>('measurements')).filter((m) => m.waistCm).map((m) => ({ date: m.date, value: m.waistCm }));
      const sets = await this.repo.db.range<ExerciseSet>('exerciseSets', 'date', addDays(lastWeekStart, -7), lastWeekEnd);
      const runs = (await this.repo.db.range<RunningSession>('runningSessions', 'date', lastWeekStart, lastWeekEnd)).length;
      const goal = await this.repo.goalFor(lastWeekEnd);
      const settings = await this.repo.settings();
      const nextWater = hydrationTarget(settings.hydration, addDays(d, 7));
      const report = weeklyReview({ weekEnd: lastWeekEnd, weights, waist, summaries, strengthChangePct: averageStrengthChange(sets), runSessions: runs, goal, weightKg: await this.repo.currentWeight(), hydrationNextMl: nextWater > goal.waterMl ? nextWater : null });
      // modo automático: aplica somente itens que não exigem confirmação e têm mudança de baixo risco (água)
      if (settings.autonomy === 'automatica') {
        for (const p of report.proposals) {
          if (!p.requiresConfirmation && p.change?.field === 'waterMl') {
            await this.repo.setManualGoal(d, { ...goal, waterMl: p.change.to }, `Automático: ${p.justification}`, 'revisao-semanal');
            p.status = 'aplicada-automaticamente';
            p.decidedAt = Date.now();
          }
        }
      }
      await this.repo.db.put('weeklyReports', report);
      const pend = report.proposals.filter((p) => p.status === 'pendente').length;
      return { result: `Revisão da semana de ${formatShortDate(lastWeekStart)} gerada com ${report.proposals.length} proposta(s).`, justification: `${pend} aguardando decisão; nunca baseada em pesagem isolada.`, status: pend ? 'pendente-aprovacao' : 'sucesso' };
    },
    lembretes: async () => {
      const d = today();
      const s = await this.repo.settings();
      const ctx = await this.repo.buildContext(d);
      const reminders = dailyReminders(s, d, ctx.medications, ctx.supplementList, { workoutToday: !!ctx.workoutDay, runToday: ctx.isRunDay });
      await this.repo.db.put('kv', { id: 'reminders', value: { date: d, list: reminders } });
      return { result: `${reminders.length} lembrete(s) para hoje${s.notifications.enabled ? '' : ' (notificações desativadas — aparecem no app)'}.`, justification: `Horário silencioso ${s.notifications.quietHours.start}–${s.notifications.quietHours.end}; limite ${s.notifications.maxPerDay}/dia.` };
    },
    sincronizacao: async () => {
      const r = await processHealthInbox(this.repo);
      if (r.imported) {
        await this.repo.saveSettings({ lastHealthSync: Date.now() });
        for (const d of r.dates) this.touch(d);
        await this.flush();
      }
      return { result: r.message, justification: 'Deduplicação por chave estável de cada amostra.', status: r.imported ? 'sucesso' : 'ignorada' };
    },
    'base-nutricional': async () => {
      const issues: string[] = [];
      if (!this.repo.tacoFoods.length) issues.push('Base TACO não carregada');
      else if (this.repo.tacoMeta && this.repo.tacoFoods.length !== this.repo.tacoMeta.count) issues.push('Base TACO incompleta');
      const off = this.repo.customFoods.filter((f) => f.source === 'Open Food Facts');
      const stale = off.filter((f) => Date.now() - (f.updatedAt ?? 0) > 180 * 86_400_000).length;
      return { result: issues.length ? issues.join('; ') : `TACO íntegra (${this.repo.tacoFoods.length} alimentos); ${off.length} produto(s) do Open Food Facts em cache${stale ? `, ${stale} com mais de 180 dias` : ''}.`, justification: 'Verificação local de contagem e idade do cache.', status: issues.length ? 'erro' : 'sucesso' };
    },
    compras: async () => {
      const d = today();
      const ws = weekStart(addDays(d, weekday(d) === 0 ? 1 : 0));
      const lists = await this.repo.db.getAll<ShoppingList>('shoppingLists');
      if (lists.some((l) => l.generated && l.weekStart === ws)) return { result: 'Lista da semana já existe.', justification: '—', status: 'ignorada' };
      if (weekday(d) !== 0 && lists.some((l) => l.generated)) return { result: 'Próxima lista no domingo.', justification: 'Geração semanal.', status: 'ignorada' };
      const items = await this.weeklyShopping();
      await this.repo.saveShoppingList({ id: uid('sl-'), title: `Compras da semana ${formatShortDate(ws)}`, createdAt: Date.now(), weekStart: ws, items, status: 'aberta', generated: true });
      return { result: `Lista com ${items.length} item(ns) gerada.`, justification: 'Cardápio semanal − despensa + estoque baixo. Nada é marcado como comprado automaticamente.' };
    },
    briefing: async () => {
      const ctx = await this.repo.buildContext();
      const sections = morningBriefing(ctx);
      await this.repo.db.put('kv', { id: `briefing-${ctx.date}`, value: sections });
      return { result: `Briefing de ${formatShortDate(ctx.date)} pronto (${sections.length} seções).`, justification: 'Somente dados registrados e planejamento atual.' };
    },
    'revisao-noturna': async () => {
      const sections = await this.buildNightReview();
      await this.repo.db.put('kv', { id: `night-${today()}`, value: sections });
      return { result: 'Revisão noturna pronta.', justification: 'Resumo do dia e preparação de amanhã, sem punição.' };
    },
    backup: async () => {
      const dump = await this.repo.db.dump();
      delete dump.photos; // instantâneo leve (fotos ficam no backup exportado)
      await saveSnapshot('diario', dump, 3);
      const s = await this.repo.settings();
      const days = s.lastBackupAt ? Math.floor((Date.now() - s.lastBackupAt) / 86_400_000) : null;
      return { result: 'Instantâneo local criado (mantidos os 3 mais recentes).', justification: days == null ? 'Nenhum backup exportado ainda — exporte um backup protegido em Perfil > Dados.' : `Último backup exportado há ${days} dia(s).` };
    },
    memoria: async () => {
      const mem = await this.repo.db.getAll<MemoryItem>('memory');
      const stale = mem.filter((m) => m.count <= 1 && Date.now() - m.lastSeen > 120 * 86_400_000);
      if (stale.length) await this.repo.db.deleteMany('memory', stale.map((m) => m.id));
      const top = [...frequentFoods(mem, 3).keys()].map((id) => this.repo.foodMap.get(id)?.name.split(',')[0]).filter(Boolean);
      return { result: `${mem.length - stale.length} item(ns) na memória${top.length ? `; mais frequentes: ${top.join(', ')}` : ''}.`, justification: stale.length ? `${stale.length} item(ns) antigos e raros removidos.` : 'Nada a limpar.' };
    },
    hidratacao: async (def) => {
      const d = today();
      const s = await this.repo.settings();
      const g = await this.repo.goalFor(d);
      const target = hydrationTarget(s.hydration, d);
      if (target <= g.waterMl) return { result: `Meta de água: ${fmt(g.waterMl)} ml.`, justification: 'Degrau atual já aplicado.', status: 'ignorada' };
      const sums = await this.repo.summaries(addDays(d, -6), addDays(d, -1));
      const avg = mean(sums.map((x) => x.waterMl)) ?? 0;
      const why = `Hidratação progressiva: +${s.hydration.stepMl} ml/semana até ${fmt(s.hydration.targetMl)} ml. Média recente: ${fmt(avg)} ml.`;
      if (avg < g.waterMl * 0.7) return { result: 'Degrau adiado: meta atual ainda não alcançada com frequência.', justification: why, status: 'ignorada' };
      if (policy(s.autonomy, def.risk) === 'executar') {
        await this.repo.setManualGoal(d, { ...g, waterMl: target }, why, 'calculado');
        return { result: `Meta de água: ${fmt(g.waterMl)} → ${fmt(target)} ml.`, justification: why };
      }
      await this.addAction({ task: def.key, kind: 'water', title: `Água: ${fmt(g.waterMl)} → ${fmt(target)} ml`, justification: why, payload: { to: target }, risk: 'medio' });
      return { result: 'Novo degrau de água aguardando aprovação.', justification: why, status: 'pendente-aprovacao' };
    },
  };

  // ------------------------------------------------------------------ utilitários usados também pela UI
  async periodData(start: ISODate, end: ISODate) {
    return {
      start, end,
      summaries: await this.repo.summaries(start, end),
      weights: (await this.repo.weights()).map((w) => ({ date: w.date, value: w.kg })),
      measurements: await this.repo.db.getAll<any>('measurements'),
      sets: await this.repo.db.range<ExerciseSet>('exerciseSets', 'date', start, end),
      runs: await this.repo.db.range<RunningSession>('runningSessions', 'date', start, end),
    };
  }

  async weeklyMenu() {
    const d = today();
    const settings = await this.repo.settings();
    const goal = await this.repo.goalFor(d);
    const pantry = await this.repo.db.getAll<PantryItem>('pantry');
    const mem = await this.repo.db.getAll<MemoryItem>('memory');
    const profile = await this.repo.profile();
    const hunger = (await this.repo.db.range<any>('hunger', 'date', addDays(d, -6), d)).map((h) => h.hunger);
    return planWeek(settings.mealSlots, goal.kcal, goal.proteinG, this.repo.foodMap, {
      hunger: mean(hunger), sweetCraving: null, minutesToWorkout: null, pantry, preferences: profile.foodPreferences, frequentFoodIds: frequentFoods(mem),
    });
  }

  async weeklyShopping() {
    const week = await this.weeklyMenu();
    const pantry = await this.repo.db.getAll<PantryItem>('pantry');
    return buildShoppingList(week, pantry);
  }

  async buildNightReview(): Promise<BriefSection[]> {
    const d = today();
    const ctx = await this.repo.buildContext(d);
    const tomorrow = addDays(d, 1);
    const tctx = await this.repo.buildContext(tomorrow);
    const first = tctx.settings.mealSlots.find((m) => m.enabled);
    return nightReview(ctx, { workoutTitle: tctx.workoutDay?.title, runTitle: tctx.runWorkout?.title, firstMeal: first ? `${first.label} às ${first.time}` : undefined });
  }

  async latestMood(): Promise<MoodEntry | undefined> {
    return (await this.repo.db.getAll<MoodEntry>('mood')).sort((a, b) => b.ts - a.ts)[0];
  }

  async reminders(): Promise<Reminder[]> {
    const v = (await this.repo.db.get<{ id: string; value: { date: string; list: Reminder[] } }>('kv', 'reminders'))?.value;
    return v && v.date === today() ? v.list : [];
  }
}
