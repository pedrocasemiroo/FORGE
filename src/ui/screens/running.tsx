import { useEffect, useRef, useState } from 'preact/hooks';
import { useServices, useQuery, act, go, toast, type Route } from '../state';
import { Button, Card, Empty, ErrorBox, Field, Header, Kpi, Loading, NumberInput, Row, Scale, SectionTitle, Segmented, Tag, ToggleRow } from '../components';
import { RouteMap } from '../charts';
import { formatDuration, formatShortDate, today, weekday } from '../../core/dates';
import { fmt, formatPace, paceSecPerKm } from '../../core/units';
import { RUN_SAFETY, RUN_WEEKS, RouteTracker, TALK_TEST_LABEL, adaptRunPlan, runWorkout, totalSeconds, treadmillDistance } from '../../core/running';
import { haptic, keepAwake, speak } from '../../services/device';
import type { RunInterval, RunWorkout, RunningRoute, RunningSession, RunSplit } from '../../core/types';

const KIND_LABEL: Record<RunInterval['kind'], string> = { aquecimento: 'Aquecimento (caminhada)', corrida: 'Trote leve', caminhada: 'Caminhada', desaquecimento: 'Desaquecimento' };
const KIND_CLASS: Record<RunInterval['kind'], string> = { aquecimento: 'phase-aquecimento', corrida: 'phase-corrida', caminhada: 'phase-caminhada', desaquecimento: 'phase-aquecimento' };
const SYMPTOMS = ['Dor no peito', 'Tontura ou quase desmaio', 'Palpitação forte', 'Falta de ar anormal', 'Dor articular', 'Dor na canela'];

export function RunningScreen({ route }: { route: Route }) {
  const rest = route.sub.replace(/^corrida\/?/, '');
  if (rest === 'ao-vivo') return <LiveRun mode={(route.params.get('modo') as 'gps' | 'esteira') ?? 'gps'} free={route.params.get('livre') === '1'} />;
  if (rest === 'manual') return <ManualRun />;
  if (rest.startsWith('s/')) return <RunDetail id={rest.slice(2)} />;
  return <RunHome />;
}

function useTodayRun() {
  const { repo } = useServices();
  return useQuery(async () => {
    const plan = await repo.runningPlan();
    const settings = await repo.settings();
    const sessions = (await repo.db.getAll<RunningSession>('runningSessions')).sort((a, b) => b.startedAt - a.startedAt);
    const wd = weekday(today());
    const idx = settings.routine.runDays.indexOf(wd);
    const sessionNo = settings.routine.optionalRunDay === wd ? 3 : idx >= 0 ? idx + 1 : (sessions.filter((s) => s.week === plan.currentWeek).length % 2) + 1;
    const workout = runWorkout(plan.currentWeek, sessionNo);
    const scheduled = idx >= 0 || settings.routine.optionalRunDay === wd;
    return { plan, settings, sessions, workout, scheduled };
  });
}

function RunHome() {
  const q = useTodayRun();
  if (q.error) return <div class="screen"><ErrorBox error={q.error} retry={q.reload} /></div>;
  if (!q.data) return <div class="screen"><Header title="Corrida" back="treino" /><Loading rows={4} /></div>;
  const { plan, sessions, workout, scheduled, settings } = q.data;
  const adapt = adaptRunPlan(plan.currentWeek, sessions.filter((s) => s.date >= plan.startDate));
  const dayNames = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  return (
    <div class="screen stack">
      <Header title="Corrida" sub={`Plano de 8 semanas · semana ${plan.currentWeek}/${RUN_WEEKS}`} />
      <div class="chips">
        <button class="chip" onClick={() => go('treino')}>Musculação</button>
        <button class="chip on">Corrida</button>
      </div>
      <Card class="accent" title={<h3>{scheduled ? 'Hoje' : 'Próxima sessão'}{workout.optional ? ' · opcional' : ''}</h3>} action={<span class="badge lime">{formatDuration(totalSeconds(workout))}</span>}>
        <div style={{ fontWeight: 700 }}>{workout.title}</div>
        <IntervalStrip w={workout} />
        <p class="small muted">Ritmo pelo <b>teste da fala</b>: você deve conseguir falar frases completas. Mais devagar é melhor. Dias planejados: {settings.routine.runDays.map((d) => dayNames[d]).join(' e ')}{settings.routine.optionalRunDay != null ? ` (+ ${dayNames[settings.routine.optionalRunDay]} opcional)` : ''}.</p>
        <div class="grid2">
          <Button variant="primary" icon="map" onClick={() => go('treino/corrida/ao-vivo?modo=gps')}>Rua (GPS)</Button>
          <Button icon="run" onClick={() => go('treino/corrida/ao-vivo?modo=esteira')}>Esteira</Button>
        </div>
        <div class="row" style={{ marginTop: '0.5rem' }}>
          <Button small variant="ghost" onClick={() => go('treino/corrida/ao-vivo?modo=gps&livre=1')}>Corrida livre</Button>
          <Button small variant="ghost" onClick={() => go('treino/corrida/manual')}>Registrar manualmente</Button>
        </div>
      </Card>
      <Card title={<h3>Progressão</h3>} action={<Tag kind="recomendacao" />}>
        <p class="small" style={{ marginTop: 0 }}>{adapt.reason}</p>
        <p class="tiny faint" style={{ margin: 0 }}>Mudanças de semana são propostas pelo Autopilot e aplicadas conforme seu modo de autonomia. {plan.history.length ? `Última mudança: semana ${plan.history[plan.history.length - 1].from} → ${plan.history[plan.history.length - 1].to}.` : ''}</p>
      </Card>
      <Card title={<h3>Segurança</h3>}>
        <ul class="small" style={{ paddingLeft: '1.1rem', margin: 0 }}>{RUN_SAFETY.map((s, i) => <li key={i} style={{ marginBottom: '0.3rem' }}>{s}</li>)}</ul>
      </Card>
      <SectionTitle>Histórico</SectionTitle>
      {sessions.length === 0 ? <Empty icon="🏃" title="Nenhuma corrida registrada" /> : (
        <Card>
          <div class="list">
            {sessions.slice(0, 30).map((s) => (
              <Row key={s.id} title={`${formatShortDate(s.date)} · ${s.mode === 'gps' ? 'Rua' : s.mode === 'esteira' ? 'Esteira' : 'Manual'}${s.week ? ` · S${s.week}` : ''}`}
                meta={`${fmt(s.distanceM / 1000, 2)} km · ${formatDuration(s.durationSec)} · ${s.distanceM > 0 ? formatPace(paceSecPerKm(s.distanceM, s.durationSec)) + '/km' : '—'}${s.effort != null ? ` · esforço ${s.effort}/10` : ''}`}
                onClick={() => go(`treino/corrida/s/${s.id}`)} />
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function IntervalStrip({ w, current }: { w: RunWorkout; current?: number }) {
  const total = totalSeconds(w);
  const color = { aquecimento: 'var(--orange)', corrida: 'var(--lime)', caminhada: 'var(--blue)', desaquecimento: 'var(--orange)' };
  return (
    <div style={{ display: 'flex', gap: '2px', height: '0.7rem', margin: '0.6rem 0', borderRadius: '0.35rem', overflow: 'hidden' }} aria-hidden="true">
      {w.intervals.map((i, k) => <div key={k} style={{ flex: i.seconds / total, background: color[i.kind], opacity: current == null || k === current ? 1 : k < current ? 0.35 : 0.7 }} />)}
    </div>
  );
}

// ------------------------------------------------------------------ ao vivo
interface Live {
  startedAt: number;
  pausedMs: number;
  pauseStart: number | null;
}

function LiveRun({ mode, free }: { mode: 'gps' | 'esteira'; free: boolean }) {
  const q = useTodayRun();
  const [live, setLive] = useState<Live | null>(null);
  const [now, setNow] = useState(Date.now());
  const [gpsInfo, setGpsInfo] = useState<{ acc: number | null; error: string | null }>({ acc: null, error: null });
  const [finished, setFinished] = useState<{ seconds: number; distanceM: number; splits: RunSplit[]; points: RunningRoute['points']; completedPlan: boolean } | null>(null);
  const tracker = useRef(new RouteTracker());
  const watchId = useRef<number | null>(null);
  const release = useRef<(() => void) | null>(null);
  const lastIdx = useRef(-1);
  const voice = useRef(true);

  const moving = live ? Math.max(0, ((live.pauseStart ?? now) - live.startedAt - live.pausedMs) / 1000) : 0;
  const workout = q.data?.workout;
  let idx = -1;
  let left = 0;
  if (workout && !free) {
    let acc = 0;
    for (let i = 0; i < workout.intervals.length; i++) {
      acc += workout.intervals[i].seconds;
      if (moving < acc) { idx = i; left = acc - moving; break; }
    }
    if (idx === -1 && live) idx = workout.intervals.length; // terminou
  }

  useEffect(() => {
    if (!live || live.pauseStart) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [live?.pauseStart, !!live]);

  // anúncios por voz e vibração na troca de intervalo
  useEffect(() => {
    if (!live || free || !workout || idx === lastIdx.current) return;
    lastIdx.current = idx;
    haptic([150, 80, 150]);
    if (idx >= workout.intervals.length) {
      if (voice.current) speak('Treino concluído. Excelente trabalho. Caminhe um pouco antes de parar.');
      return;
    }
    const it = workout.intervals[idx];
    if (voice.current) speak(`${KIND_LABEL[it.kind]} por ${it.seconds >= 60 ? `${Math.round(it.seconds / 6) / 10} minutos` : `${it.seconds} segundos`}.${it.kind === 'corrida' ? ' Ritmo em que dá para conversar.' : ''}`);
  }, [idx, !!live]);

  useEffect(() => () => {
    if (watchId.current != null) navigator.geolocation?.clearWatch(watchId.current);
    release.current?.();
  }, []);

  const start = async () => {
    const t0 = Date.now();
    setLive({ startedAt: t0, pausedMs: 0, pauseStart: null });
    setNow(t0);
    release.current = await keepAwake();
    if (mode === 'gps') {
      if (!('geolocation' in navigator)) { setGpsInfo({ acc: null, error: 'GPS indisponível neste navegador.' }); return; }
      watchId.current = navigator.geolocation.watchPosition(
        (p) => {
          setGpsInfo({ acc: Math.round(p.coords.accuracy), error: null });
          setLive((l) => {
            if (l && !l.pauseStart) {
              const mv = (Date.now() - l.startedAt - l.pausedMs) / 1000;
              const before = tracker.current.splits.length;
              tracker.current.add({ lat: p.coords.latitude, lon: p.coords.longitude, ts: p.timestamp, acc: p.coords.accuracy }, mv);
              if (tracker.current.splits.length > before && voice.current) {
                const s = tracker.current.splits[tracker.current.splits.length - 1];
                speak(`Quilômetro ${s.km}. Parcial ${Math.floor(s.seconds / 60)} minutos e ${Math.round(s.seconds % 60)} segundos.`);
              }
            }
            return l;
          });
        },
        (e) => setGpsInfo({ acc: null, error: e.code === 1 ? 'Permissão de localização negada. Ative em Ajustes → Privacidade → Serviços de Localização.' : 'Sinal de GPS fraco. Continue — o tempo segue contando.' }),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
      );
    }
    if (voice.current) speak(free ? 'Corrida livre iniciada.' : 'Treino iniciado. Comece caminhando.');
  };

  const pause = () => setLive((l) => (l ? { ...l, pauseStart: Date.now() } : l));
  const resume = () => setLive((l) => (l && l.pauseStart ? { ...l, pausedMs: l.pausedMs + (Date.now() - l.pauseStart), pauseStart: null } : l));
  const stop = () => {
    if (!live) return;
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    release.current?.();
    const secs = Math.round(moving);
    setFinished({
      seconds: secs, distanceM: Math.round(tracker.current.distanceM), splits: tracker.current.splits,
      points: tracker.current.points.map((p) => [p.lat, p.lon, p.ts, Math.round(p.acc)]),
      completedPlan: !free && !!workout && secs >= totalSeconds(workout) - 30,
    });
    setLive(null);
  };

  if (q.error) return <div class="screen"><ErrorBox error={q.error} retry={q.reload} /></div>;
  if (!workout) return <div class="screen"><Loading /></div>;
  if (finished) return <PostRun mode={mode} free={free} workout={workout} result={finished} />;

  const dist = tracker.current.distanceM;
  const cur = !free && idx >= 0 && idx < workout.intervals.length ? workout.intervals[idx] : null;
  return (
    <div class="screen stack">
      <Header title={free ? 'Corrida livre' : `Semana ${workout.week} · sessão ${workout.session}`} sub={mode === 'gps' ? 'Rua · GPS' : 'Esteira'} back={live ? undefined : 'treino/corrida'} />
      {!free && <IntervalStrip w={workout} current={live ? idx : undefined} />}
      <div class="card center" style={{ padding: '1.5rem 1rem' }}>
        {cur ? <span class={`phase-pill ${KIND_CLASS[cur.kind]}`}>{KIND_LABEL[cur.kind]}</span> : live && !free ? <span class="phase-pill phase-corrida">Concluído ✓</span> : null}
        <div class="timer-big" style={{ margin: '0.8rem 0' }} aria-live="off">{cur ? formatDuration(Math.ceil(left)) : formatDuration(Math.round(moving))}</div>
        <div class="small muted">{cur ? `Total ${formatDuration(Math.round(moving))} de ${formatDuration(totalSeconds(workout))}` : 'Tempo em movimento'}</div>
      </div>
      <div class="grid3">
        <Kpi label="Distância" value={mode === 'gps' ? `${fmt(dist / 1000, 2)} km` : '—'} hint={mode === 'esteira' ? 'informe no fim' : undefined} />
        <Kpi label="Ritmo médio" value={mode === 'gps' && dist > 50 ? formatPace(paceSecPerKm(dist, moving)) : '—'} hint="min/km" />
        <Kpi label="GPS" value={mode === 'gps' ? (gpsInfo.acc != null ? `±${gpsInfo.acc} m` : '…') : 'off'} />
      </div>
      {gpsInfo.error && <div class="notice" role="alert">{gpsInfo.error}</div>}
      {mode === 'gps' && <div class="notice">No iPhone, mantenha o FORGE aberto e a tela ligada durante a corrida: apps web não registram GPS em segundo plano. Para gravar com a tela bloqueada, use o app Exercício do Apple Watch/iPhone e importe depois via Apple Saúde.</div>}
      {!live ? (
        <>
          <ToggleRow title="Comandos de voz" desc="Anuncia trocas de intervalo e cada quilômetro" checked={voice.current} onChange={(v) => { voice.current = v; setNow(Date.now()); }} />
          <Button variant="primary" block icon="play" onClick={start}>Começar</Button>
          <p class="tiny faint">{RUN_SAFETY[0]}</p>
        </>
      ) : (
        <div class="grid2">
          {live.pauseStart ? <Button variant="primary" icon="play" onClick={resume}>Retomar</Button> : <Button icon="pause" onClick={pause}>Pausar</Button>}
          <Button variant="danger" icon="stop" onClick={() => { if (confirm('Encerrar a corrida?')) stop(); }}>Encerrar</Button>
        </div>
      )}
      {tracker.current.splits.length > 0 && (
        <Card title={<h3>Parciais</h3>}>
          {tracker.current.splits.map((s) => <Row key={s.km} title={`Km ${s.km}`} right={<span class="num">{formatPace(s.seconds)}</span>} />)}
        </Card>
      )}
    </div>
  );
}

function PostRun({ mode, free, workout, result }: { mode: 'gps' | 'esteira'; free: boolean; workout: RunWorkout; result: { seconds: number; distanceM: number; splits: RunSplit[]; points: RunningRoute['points']; completedPlan: boolean } }) {
  const { repo } = useServices();
  const [effort, setEffort] = useState<number | null>(null);
  const [talk, setTalk] = useState<RunningSession['talkTest']>('conversa');
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [completed, setCompleted] = useState(result.completedPlan);
  const [speed, setSpeed] = useState<number | null>(null);
  const [incline, setIncline] = useState<number | null>(null);
  const [distKm, setDistKm] = useState<number | null>(mode === 'gps' ? Math.round(result.distanceM / 10) / 100 : null);
  const [notes, setNotes] = useState('');
  const serious = symptoms.some((s) => SYMPTOMS.slice(0, 4).includes(s));
  const distanceM = mode === 'esteira' ? (distKm != null ? Math.round(distKm * 1000) : speed ? treadmillDistance(speed, result.seconds) : 0) : Math.round((distKm ?? 0) * 1000);
  const save = async () => {
    const s = await act(() => repo.saveRun({
      date: today(), mode, week: free ? undefined : workout.week, session: free ? undefined : workout.session, startedAt: Date.now() - result.seconds * 1000,
      durationSec: result.seconds, distanceM, splits: result.splits, completedPlan: !free && completed, effort: effort ?? undefined, talkTest: talk,
      treadmill: mode === 'esteira' ? { speedKmh: speed ?? undefined, inclinePct: incline ?? undefined } : undefined,
      symptoms: symptoms.length ? symptoms : undefined, notes: notes || undefined, source: 'manual',
    }, result.points), 'Corrida salva 🏃');
    if (s) go(`treino/corrida/s/${s.id}`);
  };
  return (
    <div class="screen stack">
      <Header title="Corrida concluída" sub={`${formatDuration(result.seconds)} em movimento`} />
      {mode === 'gps' && result.points.length > 1 && <RouteMap points={result.points} />}
      {mode === 'esteira' ? (
        <Card title={<h3>Dados da esteira</h3>}>
          <div class="grid2">
            <Field label="Velocidade média (km/h)"><NumberInput value={speed} onChange={setSpeed} step={0.1} label="velocidade" /></Field>
            <Field label="Inclinação (%)"><NumberInput value={incline} onChange={setIncline} step={0.5} label="inclinação" /></Field>
          </div>
          <Field label="Distância do painel (km)" hint="se informado, tem prioridade sobre o cálculo pela velocidade"><NumberInput value={distKm} onChange={setDistKm} step={0.01} label="distância" /></Field>
          <p class="tiny faint">Distância calculada: {fmt(distanceM / 1000, 2)} km {distKm == null && speed ? '(velocidade × tempo — estimativa)' : ''}</p>
        </Card>
      ) : (
        <Card class="tight"><Field label="Distância (km)" hint="medida pelo GPS; corrija se necessário"><NumberInput value={distKm} onChange={setDistKm} step={0.01} label="distância" /></Field></Card>
      )}
      <Card title={<h3>Como foi</h3>}>
        <div class="col">
          <Scale label="Esforço percebido (0–10)" value={effort} onChange={setEffort} />
          <Field label="Teste da fala">
            <Segmented value={talk!} onChange={setTalk} options={(Object.keys(TALK_TEST_LABEL) as (keyof typeof TALK_TEST_LABEL)[]).map((k) => ({ value: k, label: k === 'conversa' ? 'Conversava' : k === 'frases-curtas' ? 'Frases curtas' : 'Não falava' }))} />
          </Field>
          {!free && <ToggleRow title="Completei o plano da sessão" checked={completed} onChange={setCompleted} />}
          <Field label="Sintomas (marque se houve)">
            <div class="chips" style={{ flexWrap: 'wrap' }}>
              {SYMPTOMS.map((s) => <button key={s} class={`chip ${symptoms.includes(s) ? 'on' : ''}`} onClick={() => setSymptoms(symptoms.includes(s) ? symptoms.filter((x) => x !== s) : [...symptoms, s])}>{s}</button>)}
            </div>
          </Field>
          {serious && <div class="notice" role="alert" style={{ borderColor: 'var(--red)' }}><b class="red">Atenção:</b> dor no peito, tontura, palpitação forte ou falta de ar anormal exigem avaliação médica antes de voltar a correr. Em caso de sintomas agora, procure atendimento (SAMU 192).</div>}
          <Field label="Notas"><input class="input" value={notes} onInput={(e) => setNotes(e.currentTarget.value)} /></Field>
          <Button variant="primary" block onClick={save}>Salvar corrida</Button>
          <Button variant="ghost" block onClick={() => { if (confirm('Descartar esta corrida?')) go('treino/corrida'); }}>Descartar</Button>
        </div>
      </Card>
    </div>
  );
}

function ManualRun() {
  const { repo } = useServices();
  const [mode, setMode] = useState<'manual' | 'esteira'>('manual');
  const [minutes, setMinutes] = useState<number | null>(null);
  const [km, setKm] = useState<number | null>(null);
  const [effort, setEffort] = useState<number | null>(null);
  const [date, setDate] = useState(today());
  const [planned, setPlanned] = useState(false);
  const q = useTodayRun();
  return (
    <div class="screen stack">
      <Header title="Registrar corrida" back="treino/corrida" />
      <Card>
        <div class="col">
          <Segmented value={mode} onChange={setMode} options={[{ value: 'manual', label: 'Rua/outro' }, { value: 'esteira', label: 'Esteira' }]} />
          <Field label="Data"><input class="input" type="date" value={date} max={today()} onInput={(e) => setDate(e.currentTarget.value)} /></Field>
          <div class="grid2">
            <Field label="Duração (min)"><NumberInput value={minutes} onChange={setMinutes} label="minutos" /></Field>
            <Field label="Distância (km)"><NumberInput value={km} onChange={setKm} step={0.01} label="quilômetros" /></Field>
          </div>
          <Scale label="Esforço (0–10)" value={effort} onChange={setEffort} />
          {q.data && <ToggleRow title={`Foi a sessão do plano (semana ${q.data.plan.currentWeek})`} checked={planned} onChange={setPlanned} />}
          <Button variant="primary" block disabled={!minutes} onClick={async () => {
            const s = await act(() => repo.saveRun({
              date, mode, startedAt: Date.now(), durationSec: Math.round((minutes ?? 0) * 60), distanceM: Math.round((km ?? 0) * 1000), splits: [],
              completedPlan: planned, week: planned ? q.data?.plan.currentWeek : undefined, session: planned ? q.data?.workout.session : undefined, effort: effort ?? undefined, source: 'manual',
            }), 'Corrida registrada');
            if (s) go('treino/corrida');
          }}>Salvar</Button>
        </div>
      </Card>
    </div>
  );
}

function RunDetail({ id }: { id: string }) {
  const { repo } = useServices();
  const q = useQuery(async () => ({ s: await repo.db.get<RunningSession>('runningSessions', id), r: await repo.db.get<RunningRoute>('runningRoutes', `route-${id}`) }), [id]);
  if (q.error) return <div class="screen"><ErrorBox error={q.error} /></div>;
  if (!q.data) return <div class="screen"><Loading /></div>;
  const { s, r } = q.data;
  if (!s) return <div class="screen"><Header title="Corrida" back="treino/corrida" /><Empty title="Corrida não encontrada" /></div>;
  return (
    <div class="screen stack">
      <Header title={`Corrida · ${formatShortDate(s.date)}`} sub={s.mode === 'gps' ? 'Rua · GPS' : s.mode === 'esteira' ? 'Esteira' : 'Registro manual'} back="treino/corrida" />
      <div class="grid3">
        <Kpi label="Distância" value={`${fmt(s.distanceM / 1000, 2)} km`} />
        <Kpi label="Tempo" value={formatDuration(s.durationSec)} />
        <Kpi label="Ritmo" value={s.distanceM > 0 ? formatPace(paceSecPerKm(s.distanceM, s.durationSec)) : '—'} hint="min/km" />
      </div>
      {r && <RouteMap points={r.points} />}
      <Card>
        <div class="list">
          {s.week && <Row title="Plano" meta={`Semana ${s.week}, sessão ${s.session} · ${s.completedPlan ? 'concluída' : 'não concluída'}`} />}
          {s.effort != null && <Row title="Esforço" meta={`${s.effort}/10`} />}
          {s.talkTest && <Row title="Teste da fala" meta={TALK_TEST_LABEL[s.talkTest]} />}
          {s.treadmill?.speedKmh && <Row title="Esteira" meta={`${fmt(s.treadmill.speedKmh, 1)} km/h · inclinação ${fmt(s.treadmill.inclinePct ?? 0, 1)}%`} />}
          {s.avgHr && <Row title="FC média" meta={`${s.avgHr} bpm (medida por dispositivo)`} />}
          {s.symptoms?.length ? <Row title="Sintomas" meta={s.symptoms.join(', ')} /> : null}
          {s.notes && <Row title="Notas" meta={s.notes} />}
        </div>
      </Card>
      {s.splits.length > 0 && <Card title={<h3>Parciais</h3>}>{s.splits.map((x) => <Row key={x.km} title={`Km ${x.km}`} right={<span class="num">{formatPace(x.seconds)}</span>} />)}</Card>}
      <Button variant="danger" icon="trash" onClick={() => act(async () => {
        if (!confirm('Excluir esta corrida?')) return;
        await repo.db.delete('runningSessions', s.id);
        await repo.db.delete('runningRoutes', `route-${s.id}`);
        toast('Corrida excluída');
        go('treino/corrida');
      })}>Excluir</Button>
    </div>
  );
}


