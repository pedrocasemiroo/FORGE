import { useEffect, useRef, useState } from 'preact/hooks';
import { useServices, useQuery, act, go, toast, openSheet, type Route } from '../state';
import { Button, Card, Empty, ErrorBox, Field, Header, Icon, Kpi, Loading, Row, Scale, SectionTitle, Tag } from '../components';
import { LineChart } from '../charts';
import { RunningScreen } from './running';
import { addDays, formatDuration, formatShortDate, today, weekdayName, weekStart } from '../../core/dates';
import { fmt } from '../../core/units';
import { EXERCISES, EXERCISE_MAP, MUSCLE_LABEL } from '../../core/exercises';
import { bestE1rmBySession, deloadDay, e1rm, progression, weeklyVolumeByMuscle, type ProgressionAdvice } from '../../core/training';
import { haptic, keepAwake, speak } from '../../services/device';
import { learnSubstitution } from '../../core/memory';
import type { ExerciseSet, PlannedExercise, WorkoutDay, WorkoutPlan, WorkoutSession } from '../../core/types';

export function TrainingScreen({ route }: { route: Route }) {
  if (route.sub.startsWith('corrida')) return <RunningScreen route={route} />;
  if (route.sub.startsWith('sessao/')) return <SessionScreen id={route.sub.slice(7)} />;
  if (route.sub === 'exercicios') return <Library />;
  if (route.sub === 'historico') return <History />;
  return <TrainingHome />;
}

function useActivePlan() {
  const { repo } = useServices();
  return useQuery(async () => {
    const plan = await repo.activePlan();
    const ctx = await repo.buildContext();
    const advice = (await repo.db.get<{ id: string; value: { date: string; missed: string; moveTo: { dayKey: string; date: string } | null; stagnated: number; deload: { deload: boolean; reason: string } } }>('kv', 'training-advice'))?.value;
    const week = await repo.db.range<WorkoutSession>('workoutSessions', 'date', weekStart(today()), addDays(weekStart(today()), 6));
    return { plan, ctx, advice, week };
  });
}

export function effectiveDay(plan: WorkoutPlan, day: WorkoutDay, date = today()): WorkoutDay {
  return plan.deloadUntil && plan.deloadUntil >= date ? deloadDay(day) : day;
}

function TrainingHome() {
  const { repo } = useServices();
  const q = useActivePlan();
  const [open, setOpen] = useState<string | null>(null);
  if (q.error) return <div class="screen"><ErrorBox error={q.error} retry={q.reload} /></div>;
  if (!q.data) return <div class="screen"><Header title="Treino" /><Loading rows={4} /></div>;
  const { plan, ctx, advice, week } = q.data;
  const start = async (dayKey: string) => {
    if (!plan) return;
    const s = await act(() => repo.startSession(plan, dayKey));
    if (s) go(`treino/sessao/${s.id}`);
  };
  const deload = plan?.deloadUntil && plan.deloadUntil >= today();
  const todayDay = ctx.workoutDay;
  return (
    <div class="screen stack">
      <Header title="Treino" sub={plan?.name ?? 'Sem plano ativo'} />
      <div class="chips">
        <button class="chip on">Musculação</button>
        <button class="chip" onClick={() => go('treino/corrida')}>Corrida</button>
        <button class="chip" onClick={() => go('treino/exercicios')}>Exercícios</button>
        <button class="chip" onClick={() => go('treino/historico')}>Histórico e recordes</button>
      </div>

      {ctx.recovery.level !== 'ok' && (
        <Card class={ctx.recovery.level === 'baixa' ? 'danger' : 'warn'}>
          <b>Recuperação {ctx.recovery.level}</b>
          <p class="small muted" style={{ margin: '0.3rem 0 0' }}>{ctx.recovery.reasons.join(', ')}. {ctx.recovery.level === 'baixa' ? 'Hoje: mantenha cargas, priorize técnica, ou troque por caminhada leve. Sem aumento de intensidade.' : 'Treine normalmente, sem buscar recordes.'}</p>
        </Card>
      )}
      {deload && <Card class="accent"><b>Semana mais leve até {formatShortDate(plan!.deloadUntil!)}</b><p class="small muted" style={{ margin: '0.3rem 0 0' }}>Séries reduzidas ~40%, cargas mantidas, RIR ≥ 3.</p></Card>}
      {advice && advice.date === today() && advice.moveTo && (
        <Card class="warn">
          <b>Treino perdido</b>
          <p class="small muted">{advice.missed}</p>
          {advice.moveTo.date === today() && <Button small variant="primary" onClick={() => start(advice.moveTo!.dayKey)}>Fazer treino {advice.moveTo.dayKey} hoje</Button>}
        </Card>
      )}

      {plan && todayDay ? (
        <Card class="accent" title={<h3>Hoje · Treino {todayDay.key}</h3>} action={<span class="badge lime">{ctx.settings.routine.workout} · {ctx.settings.routine.workoutMinutes} min</span>}>
          <div style={{ fontWeight: 750, fontSize: '1.15rem' }}>{todayDay.title}</div>
          <div class="small muted">{todayDay.focus}</div>
          <ul class="small" style={{ paddingLeft: '1.1rem' }}>
            {effectiveDay(plan, todayDay).exercises.map((e) => <li key={e.exerciseId}>{EXERCISE_MAP.get(e.exerciseId)?.name ?? e.exerciseId} — {e.sets}×{e.repMin}–{e.repMax}{e.note ? ` ${e.note}` : ''}</li>)}
          </ul>
          {ctx.workoutSession?.status === 'concluido' ? (
            <div class="row"><span class="badge lime">✅ Concluído</span><Button small variant="ghost" onClick={() => go(`treino/sessao/${ctx.workoutSession!.id}`)}>Ver</Button></div>
          ) : (
            <Button variant="primary" block icon="play" onClick={() => start(todayDay.key)}>{ctx.workoutSession ? 'Continuar treino' : 'Iniciar treino'}</Button>
          )}
        </Card>
      ) : (
        <Card><Empty icon="🧘" title="Dia de descanso" text="Recuperação também é treino. Caminhada leve, alongamento e sono contam." /></Card>
      )}

      <SectionTitle>Semana</SectionTitle>
      {plan?.days.map((d) => {
        const done = week.find((s) => s.dayKey === d.key && (s.status === 'concluido' || s.status === 'parcial'));
        const isOpen = open === d.key;
        return (
          <Card key={d.key} onClick={isOpen ? undefined : () => setOpen(d.key)} label={`Treino ${d.key}`}>
            <div class="row between">
              <div class="grow"><b>{d.key} · {d.title}</b><div class="tiny muted">{weekdayName(d.weekday)} · {d.exercises.length} exercícios</div></div>
              {done ? <span class="badge lime">feito</span> : <span class="badge">—</span>}
            </div>
            {isOpen && (
              <div class="stack" style={{ marginTop: '0.6rem' }}>
                <div class="list">
                  {effectiveDay(plan, d).exercises.map((e) => {
                    const ex = EXERCISE_MAP.get(e.exerciseId);
                    return <Row key={e.exerciseId} title={ex?.name ?? e.exerciseId} meta={`${e.sets} séries · ${e.repMin}–${e.repMax}${e.note ? ` ${e.note}` : ' reps'} · RIR ${e.targetRir} · descanso ${e.restSec}s`} onClick={() => openExercise(e.exerciseId)} />;
                  })}
                </div>
                <div class="row">
                  <Button small variant="primary" icon="play" onClick={() => start(d.key)}>Treinar agora</Button>
                  <Button small variant="ghost" onClick={() => setOpen(null)}>Fechar</Button>
                </div>
              </div>
            )}
          </Card>
        );
      })}
      <Card class="tight">
        <p class="small muted" style={{ margin: 0 }}>
          <b>Segurança:</b> aqueça 5–10 min; técnica antes de carga. Dor aguda/articular: pare o exercício. Dor no peito, tontura, palpitação forte ou falta de ar desproporcional: pare e procure atendimento.
          Usa Concerta? Converse com seu médico sobre treino intenso e frequência cardíaca.
        </p>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ sessão
interface Draft { reps: number | null; load: number | null; rir: number | null; pain: boolean }

function SessionScreen({ id }: { id: string }) {
  const { repo } = useServices();
  const q = useQuery(async () => {
    const session = await repo.db.get<WorkoutSession>('workoutSessions', id);
    if (!session) throw new Error('Sessão não encontrada.');
    const plan = await repo.db.get<WorkoutPlan>('workoutPlans', session.planId);
    const dayRaw = plan?.days.find((d) => d.key === session.dayKey);
    const day = plan && dayRaw ? effectiveDay(plan, dayRaw, session.date) : undefined;
    const sets = await repo.setsOf(id);
    const ctx = await repo.buildContext(session.date);
    const subs = (await repo.db.get<{ id: string; value: Record<string, string> }>('kv', `subs-${id}`))?.value ?? {};
    const advice: Record<string, ProgressionAdvice> = {};
    const last: Record<string, ExerciseSet[]> = {};
    for (const p of day?.exercises ?? []) {
      const exId = subs[p.exerciseId] ?? p.exerciseId;
      last[exId] = await repo.lastSetsFor(exId, id);
      advice[exId] = progression({ ...p, exerciseId: exId }, last[exId], ctx.recovery);
    }
    return { session, day, sets, advice, last, subs, recovery: ctx.recovery };
  }, [id]);
  const [rest, setRest] = useState<{ until: number; total: number; label: string } | null>(null);
  const [finishing, setFinishing] = useState(false);
  const release = useRef<(() => void) | null>(null);

  useEffect(() => {
    let alive = true;
    void keepAwake().then((r) => { if (alive) release.current = r; else r(); });
    return () => { alive = false; release.current?.(); };
  }, []);

  if (q.error) return <div class="screen"><Header title="Treino" back="treino" /><ErrorBox error={q.error} retry={q.reload} /></div>;
  if (!q.data) return <div class="screen"><Header title="Treino" back="treino" /><Loading rows={5} /></div>;
  const { session, day, sets, advice, last, subs } = q.data;
  const readOnly = session.status !== 'em-andamento';
  const elapsed = Math.round(((session.endedAt ?? Date.now()) - session.startedAt) / 1000);
  const done = sets.filter((s) => s.completed);
  const volume = done.reduce((a, s) => a + s.reps * s.loadKg, 0);

  const startRest = (sec: number, label: string) => setRest({ until: Date.now() + sec * 1000, total: sec, label });

  return (
    <div class="screen stack">
      <Header title={`Treino ${session.dayKey}`} sub={`${session.title} · ${formatShortDate(session.date)}`} back="treino"
        right={<span class="badge num">{formatDuration(elapsed)}</span>} />
      <div class="grid3">
        <Kpi label="Séries" value={done.length} />
        <Kpi label="Volume" value={`${fmt(volume)} kg`} />
        <Kpi label="Status" value={readOnly ? (session.status === 'concluido' ? '✅' : session.status) : '▶︎'} />
      </div>
      {q.data.recovery.level === 'baixa' && !readOnly && <div class="notice">Recuperação baixa hoje: mantenha as cargas da última vez, sem buscar recordes.</div>}
      {day?.exercises.map((p) => {
        const exId = subs[p.exerciseId] ?? p.exerciseId;
        return (
          <ExerciseBlock key={p.exerciseId} planned={p} exId={exId} session={session} sets={sets.filter((s) => s.exerciseId === exId)} advice={advice[exId]} last={last[exId] ?? []}
            readOnly={readOnly} onRest={startRest}
            onSwap={async (to) => {
              await act(async () => {
                await repo.db.put('kv', { id: `subs-${id}`, value: { ...subs, [p.exerciseId]: to } });
                const mem = learnSubstitution(await repo.db.getAll('memory'), p.exerciseId, to);
                if (mem && (await repo.settings()).memoryEnabled) await repo.db.put('memory', mem);
              }, 'Exercício substituído nesta sessão');
            }} />
        );
      })}
      {!readOnly && (finishing ? <FinishForm session={session} onCancel={() => setFinishing(false)} /> : (
        <div class="grid2">
          <Button variant="ghost" onClick={() => act(async () => {
            if (!confirm('Cancelar este treino? As séries registradas ficam salvas.')) return;
            await repo.finishSession(session.id, { status: done.length ? 'parcial' : 'cancelado' });
            go('treino');
          })}>Encerrar parcial</Button>
          <Button variant="primary" icon="check" onClick={() => setFinishing(true)}>Finalizar treino</Button>
        </div>
      ))}
      {readOnly && session.rpe != null && <Card class="tight"><span class="small">Esforço da sessão: <b>{session.rpe}/10</b>{session.discomfort ? ` · Desconforto: ${session.discomfort}` : ''}</span></Card>}
      {rest && <RestTimer rest={rest} onDone={() => setRest(null)} />}
    </div>
  );
}

function ExerciseBlock({ planned, exId, session, sets, advice, last, readOnly, onRest, onSwap }: {
  planned: PlannedExercise; exId: string; session: WorkoutSession; sets: ExerciseSet[]; advice?: ProgressionAdvice; last: ExerciseSet[]; readOnly: boolean;
  onRest: (sec: number, label: string) => void; onSwap: (to: string) => void;
}) {
  const { repo } = useServices();
  const ex = EXERCISE_MAP.get(exId);
  const n = Math.max(planned.sets, sets.length);
  const defaultLoad = advice?.nextLoadKg ?? last[0]?.loadKg ?? null;
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [extra, setExtra] = useState(0);
  const total = n + extra;
  const draft = (i: number): Draft => drafts[i] ?? { reps: sets[i]?.reps ?? null, load: sets[i]?.loadKg ?? defaultLoad, rir: sets[i]?.rir ?? null, pain: sets[i]?.pain ?? false };
  const setDraft = (i: number, patch: Partial<Draft>) => setDrafts({ ...drafts, [i]: { ...draft(i), ...patch } });
  const anyPain = sets.some((s) => s.pain);
  const save = async (i: number) => {
    const d = draft(i);
    if (d.reps == null || d.load == null) { toast('Informe repetições e carga (0 para peso corporal).', 'err'); return; }
    const existing = sets[i];
    const r = await act(() => repo.logSet({ id: existing?.id, sessionId: session.id, date: session.date, exerciseId: exId, setIndex: i, reps: d.reps!, loadKg: d.load!, rir: d.rir ?? undefined, pain: d.pain, completed: true }));
    if (!r) return;
    haptic([10, 40, 10]);
    if (d.pain) toast('Dor registrada: interrompa este exercício. Se for dor no peito, tontura ou falta de ar, pare o treino e procure atendimento.', 'err');
    else if (i < total - 1) onRest(planned.restSec, ex?.name ?? '');
  };
  return (
    <Card title={<h3 style={{ cursor: 'pointer' }} onClick={() => openExercise(exId, readOnly ? undefined : onSwap)}>{ex?.name ?? exId} <span class="faint"><Icon name="info" size="0.95rem" /></span></h3>}
      action={<span class="tiny muted">{planned.sets}×{planned.repMin}–{planned.repMax}{planned.note ? ` ${planned.note}` : ''} · RIR {planned.targetRir}</span>}>
      {advice && (
        <div class={`notice`} style={{ marginBottom: '0.6rem' }}>
          <Tag kind="recomendacao" /> {advice.nextLoadKg != null ? <b>{fmt(advice.nextLoadKg, 1)} kg · {advice.nextReps}</b> : <b>{advice.nextReps} reps</b>} — {advice.reason}
          {last.length > 0 && <div class="tiny faint" style={{ marginTop: '0.25rem' }}>Última vez: {last.map((s) => `${fmt(s.loadKg, 1)}×${s.reps}`).join(' · ')}</div>}
        </div>
      )}
      {anyPain && <div class="notice" style={{ borderColor: 'var(--red)', marginBottom: '0.5rem' }}><b class="red">Dor registrada.</b> Não continue este exercício hoje. Use uma substituição sem dor ou pule.</div>}
      <div class="set-row tiny muted" aria-hidden="true"><span>#</span><span>kg</span><span>reps</span><span>RIR</span><span /></div>
      {Array.from({ length: total }, (_, i) => {
        const d = draft(i);
        const doneSet = sets[i]?.completed;
        return (
          <div key={i} class={`set-row ${doneSet ? 'done' : ''}`} style={{ marginTop: '0.35rem' }}>
            <span class="small muted num">{i + 1}</span>
            <input class="input num" inputMode="decimal" aria-label={`Carga série ${i + 1}`} disabled={readOnly} value={d.load ?? ''} onInput={(e) => setDraft(i, { load: parseFloat(e.currentTarget.value.replace(',', '.')) || (e.currentTarget.value === '0' ? 0 : null) })} />
            <input class="input num" inputMode="numeric" aria-label={`Repetições série ${i + 1}`} disabled={readOnly} value={d.reps ?? ''} placeholder={`${planned.repMin}-${planned.repMax}`} onInput={(e) => setDraft(i, { reps: parseInt(e.currentTarget.value) || null })} />
            <input class="input num" inputMode="numeric" aria-label={`RIR série ${i + 1}`} disabled={readOnly} value={d.rir ?? ''} placeholder={String(planned.targetRir)} onInput={(e) => setDraft(i, { rir: e.currentTarget.value === '' ? null : parseInt(e.currentTarget.value) })} />
            {readOnly ? <span class="center">{doneSet ? '✅' : '—'}</span> : (
              <button class={`btn icon ${doneSet ? 'primary' : ''}`} aria-label={`Concluir série ${i + 1}`} onClick={() => save(i)}><Icon name="check" /></button>
            )}
          </div>
        );
      })}
      {!readOnly && (
        <div class="row wrap" style={{ marginTop: '0.6rem' }}>
          <Button small variant="ghost" icon="plus" onClick={() => setExtra(extra + 1)}>Série</Button>
          <label class="row small" style={{ gap: '0.35rem' }}>
            <input type="checkbox" checked={draft(Math.min(sets.length, total - 1)).pain} onChange={(e) => setDraft(Math.min(sets.length, total - 1), { pain: e.currentTarget.checked })} />
            Senti dor/desconforto
          </label>
          <Button small variant="ghost" icon="timer" onClick={() => onRest(planned.restSec, ex?.name ?? '')}>Descanso {planned.restSec}s</Button>
        </div>
      )}
    </Card>
  );
}

function RestTimer({ rest, onDone }: { rest: { until: number; total: number; label: string }; onDone: () => void }) {
  const [now, setNow] = useState(Date.now());
  const [until, setUntil] = useState(rest.until);
  useEffect(() => setUntil(rest.until), [rest.until]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (left === 0) {
      haptic([200, 100, 200]);
      speak('Descanso concluído. Próxima série.');
      onDone();
    }
  }, [left === 0]);
  return (
    <div class="rest-banner" role="timer" aria-live="polite">
      <Icon name="timer" />
      <div class="grow">
        <div class="tiny muted">Descanso · {rest.label}</div>
        <div class="big num">{formatDuration(left)}</div>
      </div>
      <Button small onClick={() => setUntil(until + 15000)}>+15s</Button>
      <Button small variant="ghost" onClick={onDone}>Pular</Button>
    </div>
  );
}

function FinishForm({ session, onCancel }: { session: WorkoutSession; onCancel: () => void }) {
  const { repo } = useServices();
  const [rpe, setRpe] = useState<number | null>(null);
  const [disc, setDisc] = useState('');
  const [notes, setNotes] = useState('');
  return (
    <Card title={<h3>Como foi?</h3>}>
      <div class="col">
        <Scale label="Esforço percebido da sessão (0 = repouso, 10 = máximo)" value={rpe} onChange={setRpe} />
        <Field label="Desconforto ou dor (opcional)"><input class="input" value={disc} onInput={(e) => setDisc(e.currentTarget.value)} placeholder="Ex.: ombro direito no supino" /></Field>
        <Field label="Notas (opcional)"><input class="input" value={notes} onInput={(e) => setNotes(e.currentTarget.value)} /></Field>
        {disc && <div class="notice">Desconforto registrado: o FORGE não vai sugerir aumento de carga nesse exercício. Se persistir, procure um profissional.</div>}
        <div class="grid2">
          <Button variant="ghost" onClick={onCancel}>Voltar</Button>
          <Button variant="primary" onClick={async () => {
            const r = await act(() => repo.finishSession(session.id, { rpe: rpe ?? undefined, discomfort: disc || undefined, notes: notes || undefined }), 'Treino salvo 💪');
            if (r) go('treino');
          }}>Salvar treino</Button>
        </div>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ exercícios
export function openExercise(id: string, onSwap?: (to: string) => void) {
  const ex = EXERCISE_MAP.get(id);
  if (!ex) return;
  openSheet({
    id: 'exercise', title: ex.name,
    render: (close) => (
      <div class="stack">
        <div class="row wrap">
          {ex.primary.map((m) => <span key={m} class="badge lime">{MUSCLE_LABEL[m] ?? m}</span>)}
          {ex.secondary.map((m) => <span key={m} class="badge">{MUSCLE_LABEL[m] ?? m}</span>)}
          <span class="badge blue">{ex.equipment}</span>
        </div>
        <SectionTitle>Como executar</SectionTitle>
        <ol class="small" style={{ paddingLeft: '1.1rem', margin: 0 }}>{ex.instructions.map((s, i) => <li key={i} style={{ marginBottom: '0.3rem' }}>{s}</li>)}</ol>
        <SectionTitle>Dicas</SectionTitle>
        <ul class="small" style={{ paddingLeft: '1.1rem', margin: 0 }}>{ex.cues.map((s, i) => <li key={i}>{s}</li>)}</ul>
        <SectionTitle>Erros comuns</SectionTitle>
        <ul class="small" style={{ paddingLeft: '1.1rem', margin: 0 }}>{ex.mistakes.map((s, i) => <li key={i}>{s}</li>)}</ul>
        {ex.substitutions.length > 0 && (
          <>
            <SectionTitle>Substituições</SectionTitle>
            <div class="list">
              {ex.substitutions.map((sid) => {
                const s = EXERCISE_MAP.get(sid);
                if (!s) return null;
                return <Row key={sid} title={s.name} meta={s.equipment} right={onSwap ? <Button small onClick={() => { onSwap(sid); close(); }}>Usar</Button> : undefined} onClick={onSwap ? undefined : () => { close(); setTimeout(() => openExercise(sid), 80); }} />;
              })}
            </div>
          </>
        )}
        <p class="tiny faint">Descrição original do FORGE. Incremento de carga sugerido: {ex.loadIncrementKg ? `${ex.loadIncrementKg} kg` : 'progredir por repetições/tempo'}.</p>
      </div>
    ),
  });
}

function Library() {
  const [q, setQ] = useState('');
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const list = EXERCISES.filter((e) => !q || norm(e.name).includes(norm(q)) || e.primary.some((m) => norm(MUSCLE_LABEL[m] ?? m).includes(norm(q))));
  return (
    <div class="screen stack">
      <Header title="Exercícios" sub={`${EXERCISES.length} exercícios com instruções`} back="treino" />
      <input class="input" type="search" placeholder="Buscar por nome ou músculo" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Buscar exercício" />
      <Card>
        <div class="list">
          {list.map((e) => <Row key={e.id} title={e.name} meta={`${e.primary.map((m) => MUSCLE_LABEL[m] ?? m).join(', ')} · ${e.equipment}`} onClick={() => openExercise(e.id)} />)}
        </div>
        {!list.length && <Empty title="Nenhum exercício encontrado" />}
      </Card>
    </div>
  );
}

function History() {
  const { repo } = useServices();
  const q = useQuery(async () => {
    const sessions = (await repo.db.getAll<WorkoutSession>('workoutSessions')).sort((a, b) => b.startedAt - a.startedAt);
    const sets = await repo.db.getAll<ExerciseSet>('exerciseSets');
    return { sessions, sets };
  });
  const [ex, setEx] = useState<string>('');
  if (q.error) return <div class="screen"><ErrorBox error={q.error} retry={q.reload} /></div>;
  if (!q.data) return <div class="screen"><Header title="Histórico" back="treino" /><Loading rows={4} /></div>;
  const { sessions, sets } = q.data;
  const exercisesDone = [...new Set(sets.filter((s) => s.completed).map((s) => s.exerciseId))];
  const selected = ex || exercisesDone[0] || '';
  const history = selected ? bestE1rmBySession(sets, selected) : [];
  const records = exercisesDone.map((id) => {
    const best = sets.filter((s) => s.exerciseId === id && s.completed && !s.pain).reduce<ExerciseSet | null>((b, s) => (!b || e1rm(s.loadKg, s.reps) > e1rm(b.loadKg, b.reps) ? s : b), null);
    return { id, best };
  }).filter((r) => r.best);
  const vol = weeklyVolumeByMuscle(sets.filter((s) => s.date >= weekStart(today())));
  return (
    <div class="screen stack">
      <Header title="Histórico e recordes" back="treino" />
      {sessions.length === 0 ? <Empty icon="🏋️" title="Nenhum treino registrado ainda" text="Os recordes e a evolução de força aparecem após os primeiros treinos." /> : (
        <>
          <Card title={<h3>Evolução de força</h3>} action={<Tag kind="estimativa" />}>
            <select class="input" value={selected} onChange={(e) => setEx(e.currentTarget.value)} aria-label="Exercício">
              {exercisesDone.map((id) => <option key={id} value={id}>{EXERCISE_MAP.get(id)?.name ?? id}</option>)}
            </select>
            {history.length >= 2 ? <LineChart ariaLabel="1RM estimado por sessão" unit=" kg" series={[{ label: '1RM estimado', color: 'var(--lime)', points: history.map((h) => ({ date: h.date, value: h.best })) }]} /> : <p class="small muted">Registre ao menos 2 sessões deste exercício para ver a tendência.</p>}
            <p class="tiny faint">1RM estimado pela fórmula de Epley a partir das séries registradas — serve para comparar tendência, não é um teste máximo.</p>
          </Card>
          <Card title={<h3>Recordes pessoais</h3>}>
            <div class="list">
              {records.map((r) => <Row key={r.id} title={EXERCISE_MAP.get(r.id)?.name ?? r.id} meta={`${fmt(r.best!.loadKg, 1)} kg × ${r.best!.reps} · ${formatShortDate(r.best!.date)}`} right={<span class="small num">{fmt(e1rm(r.best!.loadKg, r.best!.reps), 1)} kg</span>} />)}
            </div>
          </Card>
          <Card title={<h3>Séries por músculo nesta semana</h3>}>
            <div class="row wrap">{Object.entries(vol).filter(([, v]) => v > 0).map(([m, v]) => <span key={m} class="badge">{MUSCLE_LABEL[m] ?? m}: {fmt(v, 1)}</span>)}</div>
            {Object.values(vol).every((v) => v === 0) && <p class="small muted">Nenhuma série nesta semana.</p>}
          </Card>
          <SectionTitle>Sessões</SectionTitle>
          <Card>
            <div class="list">
              {sessions.slice(0, 40).map((s) => {
                const n = sets.filter((x) => x.sessionId === s.id && x.completed).length;
                return <Row key={s.id} title={`${s.dayKey} · ${s.title}`} meta={`${formatShortDate(s.date)} · ${n} séries · ${s.status}${s.rpe != null ? ` · esforço ${s.rpe}/10` : ''}`} onClick={() => go(`treino/sessao/${s.id}`)} />;
              })}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
