import { useEffect, useMemo, useState } from 'preact/hooks';
import { useServices, useQuery, act, go, toast, type Route } from '../state';
import { Button, Card, Empty, ErrorBox, Header, Kpi, Loading, Row, Segmented, Tag } from '../components';
import { AdherenceCalendar, BarChart, LineChart } from '../charts';
import { openMeasurements, openPhoto, openWeight } from '../sheets/quick';
import { addDays, formatShortDate, today, weekStart } from '../../core/dates';
import { fmt } from '../../core/units';
import { forecast, movingAverage } from '../../core/trends';
import { monthRange, periodReport, strengthChanges, toCSV, type PeriodReport } from '../../core/reports';
import { describeProposalDecision } from '../../core/review';
import { download } from '../../services/device';
import type { Achievement, BodyMeasurement, DailySummary, ProgressPhoto, RunningSession, WeeklyReport } from '../../core/types';

const SUBS = [
  { value: '', label: 'Visão geral' },
  { value: 'revisao', label: 'Revisão semanal' },
  { value: 'relatorios', label: 'Relatórios' },
  { value: 'fotos', label: 'Fotos' },
  { value: 'medidas', label: 'Medidas' },
];

export function ProgressScreen({ route }: { route: Route }) {
  const sub = SUBS.some((s) => s.value === route.sub) ? route.sub : '';
  return (
    <div class="screen stack">
      <Header title="Evolução" sub="Fatos, estimativas e recomendações separados" />
      <nav class="chips no-print" aria-label="Seções de evolução">
        {SUBS.map((s) => <button key={s.value} aria-current={sub === s.value ? 'page' : undefined} class={`chip ${sub === s.value ? 'on' : ''}`} onClick={() => go(`evolucao${s.value ? '/' + s.value : ''}`)}>{s.label}</button>)}
      </nav>
      {sub === '' && <Overview />}
      {sub === 'revisao' && <Review />}
      {sub === 'relatorios' && <Reports />}
      {sub === 'fotos' && <Photos />}
      {sub === 'medidas' && <Measures />}
    </div>
  );
}

// ------------------------------------------------------------------ visão geral
function Overview() {
  const { repo } = useServices();
  const q = useQuery(async () => {
    const profile = await repo.profile();
    const weights = await repo.weights();
    const summaries = await repo.ensureSummaries(today(), 35);
    const sets = await repo.db.range<any>('exerciseSets', 'date', profile.cycleStart, today());
    const runs = await repo.db.range<RunningSession>('runningSessions', 'date', profile.cycleStart, today());
    const achievements = (await repo.db.getAll<Achievement>('achievements')).sort((a, b) => b.date.localeCompare(a.date));
    const measurements = (await repo.db.getAll<BodyMeasurement>('measurements')).sort((a, b) => a.date.localeCompare(b.date));
    return { profile, weights, summaries, sets, runs, achievements, measurements };
  });
  if (q.error) return <ErrorBox error={q.error} retry={q.reload} />;
  if (!q.data) return <Loading rows={5} />;
  const { profile, weights, summaries, sets, runs, achievements, measurements } = q.data;
  const pts = weights.map((w) => ({ date: w.date, value: w.kg }));
  const ma = movingAverage(pts, 7);
  const f = forecast(pts, { target: profile.targetWeightKg });
  const startW = ma[0]?.value ?? profile.weightKg;
  const curW = ma[ma.length - 1]?.value ?? null;
  const strength = strengthChanges(sets);
  const last14 = summaries.slice(-14);
  const waist = measurements.filter((m) => m.waistCm).map((m) => ({ date: m.date, value: m.waistCm! }));
  return (
    <>
      <Card title={<h3>Peso</h3>} action={<Button small variant="ghost" onClick={openWeight}>Registrar</Button>}>
        <div class="grid3" style={{ marginBottom: '0.6rem' }}>
          <Kpi label="Média 7 d" value={curW != null ? `${fmt(curW, 1)}` : '—'} hint="kg" />
          <Kpi label="Variação" value={curW != null ? `${curW - startW > 0 ? '+' : ''}${fmt(curW - startW, 1)}` : '—'} hint="kg desde o início" />
          <Kpi label="Até a meta" value={curW != null ? fmt(Math.max(0, curW - profile.targetWeightKg), 1) : '—'} hint={`kg (meta ${fmt(profile.targetWeightKg, 1)})`} />
        </div>
        <LineChart ariaLabel="Peso diário, média móvel e projeção" unit=" kg" goal={{ value: profile.targetWeightKg, label: 'meta' }}
          series={[
            { label: 'Pesagens', color: 'var(--text-3)', points: pts, dots: true, width: 0 },
            { label: 'Média 7 dias', color: 'var(--lime)', points: ma },
            ...(f.projection ? [{ label: 'Projeção', color: 'var(--orange)', dashed: true, points: f.projection.map((p) => ({ date: p.date, value: p.value })) }] : []),
          ]}
          band={f.projection?.map((p) => ({ date: p.date, low: p.low, high: p.high }))} />
        <div class="notice" style={{ marginTop: '0.6rem' }}><Tag kind="estimativa" /> {f.message}</div>
        <p class="tiny faint">Peso oscila 0,5–1,5 kg por água, sal e intestino. Decisões usam médias semanais, nunca uma pesagem isolada.</p>
      </Card>

      <Card title={<h3>Consistência (5 semanas)</h3>} action={<Tag kind="fato" />}>
        <AdherenceCalendar days={summaries.map((s) => ({ date: s.date, value: s.mealsLogged || s.workoutDone || s.waterMl ? s.adherence : null }))} />
        <p class="tiny faint">Média do dia entre calorias, proteína, água, treino e medicamentos registrados.</p>
      </Card>

      <Card title={<h3>Calorias · 14 dias</h3>}>
        <BarChart ariaLabel="Calorias por dia" points={last14.map((s) => ({ date: s.date, value: s.kcal }))} goal={last14[last14.length - 1]?.goalKcal} />
      </Card>
      <Card title={<h3>Proteína · 14 dias</h3>}>
        <BarChart ariaLabel="Proteína por dia" points={last14.map((s) => ({ date: s.date, value: s.protein }))} goal={last14[last14.length - 1]?.goalProtein} />
      </Card>
      <Card title={<h3>Água · 14 dias</h3>}>
        <BarChart ariaLabel="Água por dia" color="var(--water)" points={last14.map((s) => ({ date: s.date, value: s.waterMl }))} goal={last14[last14.length - 1]?.goalWater} />
      </Card>

      <Card title={<h3>Força no ciclo</h3>} action={<Tag kind="estimativa" />}>
        {strength.length ? (
          <div class="list">{strength.slice(0, 8).map((s) => <Row key={s.name} title={s.name} meta={`1RM est.: ${fmt(s.first, 1)} → ${fmt(s.last, 1)} kg`} right={<span class={`num ${s.changePct >= 0 ? 'lime' : 'orange'}`}>{s.changePct > 0 ? '+' : ''}{fmt(s.changePct, 1)}%</span>} />)}</div>
        ) : <p class="small muted">Registre treinos para acompanhar a força.</p>}
        <a class="small" href="#/treino/historico">Recordes e histórico →</a>
      </Card>

      <Card title={<h3>Corrida no ciclo</h3>} action={<Tag kind="fato" />}>
        <div class="grid3">
          <Kpi label="Sessões" value={runs.length} />
          <Kpi label="Distância" value={`${fmt(runs.reduce((a, r) => a + r.distanceM, 0) / 1000, 1)} km`} />
          <Kpi label="Tempo" value={`${fmt(runs.reduce((a, r) => a + r.durationSec, 0) / 60)} min`} />
        </div>
      </Card>

      <Card title={<h3>Cintura</h3>} action={<Button small variant="ghost" onClick={openMeasurements}>Medir</Button>}>
        {waist.length >= 2 ? <LineChart ariaLabel="Cintura" unit=" cm" series={[{ label: 'Cintura', color: 'var(--blue)', points: waist, dots: true }]} /> : <p class="small muted">Meça a cintura na altura do umbigo, 1×/semana, mesmo horário.</p>}
      </Card>

      <Card title={<h3>Conquistas</h3>}>
        {achievements.length ? <div class="list">{achievements.map((a) => <Row key={a.id} icon={<span class="avatar">🏅</span>} title={a.title} meta={`${a.description} · ${formatShortDate(a.date)}`} />)}</div>
          : <p class="small muted">As conquistas aparecem com marcos reais (primeiro treino, sequência de registros, 10 km acumulados…).</p>}
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ revisão semanal
function Review() {
  const { repo, engine } = useServices();
  const q = useQuery(async () => (await repo.db.getAll<WeeklyReport>('weeklyReports')).filter((r) => r.kind === 'semanal' && r.proposals !== undefined).sort((a, b) => b.weekStart.localeCompare(a.weekStart)));
  const [busy, setBusy] = useState(false);
  if (q.error) return <ErrorBox error={q.error} retry={q.reload} />;
  if (!q.data) return <Loading rows={3} />;
  const reviews = q.data.filter((r) => r.id.startsWith('semanal-') || r.proposals.length);
  return (
    <>
      <div class="notice">Toda segunda-feira o FORGE compara as médias da semana anterior com as metas. Mudanças de calorias, treino ou intensidade só são aplicadas com sua aprovação. Medicamentos nunca são alterados.</div>
      <Button block busy={busy} icon="spark" onClick={async () => {
        setBusy(true);
        const [r] = await engine.runAutopilot('manual', 'revisao-semanal');
        setBusy(false);
        toast(r ? r.result : 'Revisão verificada', r?.status === 'erro' ? 'err' : 'info');
      }}>Verificar revisão agora</Button>
      {reviews.length === 0 && <Empty icon="🧭" title="Nenhuma revisão ainda" text="A primeira revisão é gerada após 7 dias de uso, com dados reais." />}
      {reviews.map((r) => (
        <Card key={r.id} title={<h3>Semana de {formatShortDate(r.weekStart)}</h3>} action={<span class="tiny muted">{formatShortDate(new Date(r.generatedAt).toISOString().slice(0, 10))}</span>}>
          <ReportBody facts={r.facts} estimates={r.estimates} recs={r.recommendations} />
          {r.proposals.map((p) => (
            <div key={p.id} class="card tight" style={{ marginTop: '0.6rem' }}>
              <div class="row between"><b>{p.title}</b><span class={`badge ${p.status === 'pendente' ? 'orange' : p.status === 'rejeitada' ? '' : 'lime'}`}>{p.status}</span></div>
              <p class="small muted" style={{ margin: '0.3rem 0' }}>{p.justification}</p>
              {p.evidence.length > 0 && <ul class="tiny" style={{ paddingLeft: '1rem', margin: '0 0 0.4rem' }}>{p.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>}
              {p.change && <div class="small">Mudança: <b>{fmt(p.change.from)} → {fmt(p.change.to)}</b> ({p.change.field === 'kcal' ? 'kcal/dia' : p.change.field === 'waterMl' ? 'ml de água/dia' : p.change.field})</div>}
              {p.status === 'pendente' ? (
                <div class="row" style={{ marginTop: '0.5rem' }}>
                  <Button small variant="primary" onClick={() => act(() => engine.decideProposal(r.id, p.id, true), 'Aprovado e aplicado')}>Aprovar</Button>
                  <Button small variant="ghost" onClick={() => act(() => engine.decideProposal(r.id, p.id, false), 'Mantido como está')}>Rejeitar</Button>
                </div>
              ) : <p class="tiny faint" style={{ margin: '0.3rem 0 0' }}>{describeProposalDecision(p)}</p>}
            </div>
          ))}
        </Card>
      ))}
    </>
  );
}

function ReportBody({ facts, estimates, recs }: { facts: string[]; estimates: string[]; recs: string[] }) {
  const block = (kind: 'fato' | 'estimativa' | 'recomendacao', title: string, list: string[]) => list.length ? (
    <div style={{ marginTop: '0.5rem' }}>
      <div class="row" style={{ gap: '0.4rem' }}><Tag kind={kind} /><span class="tiny muted">{title}</span></div>
      <ul class="small" style={{ paddingLeft: '1.1rem', margin: '0.3rem 0 0' }}>{list.map((x, i) => <li key={i} style={{ marginBottom: '0.2rem' }}>{x}</li>)}</ul>
    </div>
  ) : null;
  return <>{block('fato', 'O que aconteceu (dados registrados)', facts)}{block('estimativa', 'Estimativas (com incerteza)', estimates)}{block('recomendacao', 'Recomendações', recs)}</>;
}

// ------------------------------------------------------------------ relatórios
type Kind = PeriodReport['kind'];

function Reports() {
  const { repo, engine } = useServices();
  const [kind, setKind] = useState<Kind>('semanal');
  const [offset, setOffset] = useState(0);
  const q = useQuery(async () => {
    const profile = await repo.profile();
    const d = today();
    let start: string, end: string;
    if (kind === 'diario') { start = end = addDays(d, -offset); }
    else if (kind === 'semanal') { start = addDays(weekStart(d), -7 * offset); end = addDays(start, 6); }
    else if (kind === 'mensal') { let m = monthRange(d); for (let i = 0; i < offset; i++) m = monthRange(addDays(m.start, -1)); start = m.start; end = m.end; }
    else { start = profile.cycleStart; end = addDays(profile.cycleStart, profile.cycleDays - 1); }
    if (end > d) end = d;
    await repo.ensureSummaries(end, Math.min(70, Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1)));
    const data = await engine.periodData(start, end);
    return { report: periodReport(kind, { ...data, targetWeight: profile.targetWeightKg }), data };
  }, [kind, offset]);

  const exportCSV = () => {
    if (!q.data) return;
    const rows = q.data.data.summaries.map((s: DailySummary) => ({
      data: s.date, kcal: s.kcal, proteina_g: s.protein, carbo_g: s.carbs, gordura_g: s.fat, fibras_g: s.fiber, agua_ml: s.waterMl, peso_kg: s.weightKg ?? '', passos: s.steps ?? '',
      treino: s.workoutDone ? 'sim' : 'nao', corrida_km: (s.runDistanceM / 1000).toFixed(2), sono_h: s.sleepHours ?? '', fome_media: s.hungerAvg ?? '', meta_kcal: s.goalKcal, meta_proteina: s.goalProtein, consistencia_pct: Math.round(s.adherence * 100),
    }));
    if (!rows.length) { toast('Sem dados no período.', 'info'); return; }
    download(new Blob(['﻿' + toCSV(rows)], { type: 'text/csv;charset=utf-8' }), `forge-${kind}-${q.data.data.start}.csv`);
  };

  return (
    <>
      <div class="no-print col">
        <Segmented value={kind} onChange={(k) => { setKind(k); setOffset(0); }} options={[{ value: 'diario', label: 'Dia' }, { value: 'semanal', label: 'Semana' }, { value: 'mensal', label: 'Mês' }, { value: 'ciclo', label: '60 dias' }]} />
        {kind !== 'ciclo' && (
          <div class="row between">
            <Button small variant="ghost" onClick={() => setOffset(offset + 1)}>← Anterior</Button>
            <span class="small muted">{offset === 0 ? 'Atual' : `${offset} atrás`}</span>
            <Button small variant="ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 1))}>Próximo →</Button>
          </div>
        )}
      </div>
      {q.error && <ErrorBox error={q.error} retry={q.reload} />}
      {!q.data ? <Loading rows={4} /> : (
        <>
          <Card title={<h3>{q.data.report.title}</h3>}>
            <ReportBody facts={q.data.report.facts} estimates={q.data.report.estimates} recs={q.data.report.recommendations} />
          </Card>
          {kind !== 'diario' && q.data.report.series.kcal.length > 1 && (
            <>
              <Card title={<h3>Calorias</h3>}><BarChart ariaLabel="Calorias" points={q.data.report.series.kcal} /></Card>
              <Card title={<h3>Consistência (%)</h3>}><BarChart ariaLabel="Consistência" points={q.data.report.series.adherence} /></Card>
              {q.data.report.series.weight.length > 1 && <Card title={<h3>Peso</h3>}><LineChart ariaLabel="Peso" unit=" kg" series={[{ label: 'Peso', color: 'var(--lime)', points: q.data.report.series.weight, dots: true }]} /></Card>}
            </>
          )}
          {q.data.report.running.sessions > 0 && <Card class="tight"><span class="small">Corrida: {q.data.report.running.sessions} sessão(ões) · {fmt(q.data.report.running.distanceKm, 2)} km · melhor ritmo {q.data.report.running.bestPace}/km · {q.data.report.running.totalMin} min</span></Card>}
          <div class="grid2 no-print">
            <Button icon="download" onClick={() => window.print()}>PDF (imprimir)</Button>
            <Button icon="download" onClick={exportCSV}>CSV</Button>
          </div>
          <p class="tiny faint no-print">PDF: no iPhone, toque em Imprimir → gesto de pinça na pré-visualização → Compartilhar → Salvar em Arquivos. Gerado localmente; nada é enviado.</p>
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ fotos
function usePhotoUrls(photos: ProgressPhoto[] | undefined) {
  const urls = useMemo(() => new Map((photos ?? []).map((p) => [p.id, URL.createObjectURL(p.blob)])), [photos]);
  useEffect(() => () => { for (const u of urls.values()) URL.revokeObjectURL(u); }, [urls]);
  return urls;
}

function Photos() {
  const { repo } = useServices();
  const q = useQuery(async () => (await repo.db.getAll<ProgressPhoto>('photos')).filter((p) => p.pose !== 'refeicao').sort((a, b) => a.date.localeCompare(b.date)));
  const urls = usePhotoUrls(q.data);
  const [pose, setPose] = useState<'frente' | 'lado' | 'costas'>('frente');
  if (q.error) return <ErrorBox error={q.error} retry={q.reload} />;
  if (!q.data) return <Loading />;
  const list = q.data.filter((p) => p.pose === pose);
  const first = list[0];
  const last = list[list.length - 1];
  return (
    <>
      <div class="notice">🔒 Fotos ficam somente neste aparelho (sem nuvem), sem dados de localização (EXIF removido). Ative o bloqueio do app em Perfil → Segurança para mais privacidade.</div>
      <Button block variant="primary" icon="camera" onClick={openPhoto}>Nova foto</Button>
      <Segmented value={pose} onChange={setPose} options={[{ value: 'frente', label: 'Frente' }, { value: 'lado', label: 'Lado' }, { value: 'costas', label: 'Costas' }]} />
      {list.length === 0 ? <Empty icon="📸" title="Sem fotos nesta pose" text="Mesma luz, mesma distância, mesma roupa, 1×/semana ou a cada 15 dias." /> : (
        <>
          {list.length >= 2 && first && last && (
            <Card title={<h3>Comparação</h3>}>
              <div class="grid2">
                <figure style={{ margin: 0 }}><img src={urls.get(first.id)} alt={`Foto ${pose} de ${formatShortDate(first.date)}`} style={{ width: '100%', borderRadius: '0.7rem' }} /><figcaption class="tiny muted center">{formatShortDate(first.date)}</figcaption></figure>
                <figure style={{ margin: 0 }}><img src={urls.get(last.id)} alt={`Foto ${pose} de ${formatShortDate(last.date)}`} style={{ width: '100%', borderRadius: '0.7rem' }} /><figcaption class="tiny muted center">{formatShortDate(last.date)}</figcaption></figure>
              </div>
            </Card>
          )}
          <div class="photo-grid">
            {list.map((p) => (
              <div key={p.id} style={{ position: 'relative' }}>
                <img src={urls.get(p.id)} alt={`Foto ${pose} ${formatShortDate(p.date)}`} loading="lazy" />
                <div class="row between tiny" style={{ marginTop: '0.2rem' }}>
                  <span class="muted">{formatShortDate(p.date)}</span>
                  <button class="btn ghost small" style={{ padding: '0.1rem 0.3rem', minHeight: 0 }} aria-label="Excluir foto" onClick={() => act(async () => { if (confirm('Excluir esta foto permanentemente?')) await repo.db.delete('photos', p.id); })}>🗑</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ medidas
function Measures() {
  const { repo } = useServices();
  const q = useQuery(async () => (await repo.db.getAll<BodyMeasurement>('measurements')).sort((a, b) => b.date.localeCompare(a.date)));
  if (q.error) return <ErrorBox error={q.error} retry={q.reload} />;
  if (!q.data) return <Loading />;
  const fields: [keyof BodyMeasurement, string][] = [['waistCm', 'Cintura'], ['hipCm', 'Quadril'], ['chestCm', 'Peito'], ['armCm', 'Braço'], ['thighCm', 'Coxa']];
  const asc = [...q.data].reverse();
  return (
    <>
      <Button block variant="primary" icon="plus" onClick={openMeasurements}>Registrar medidas</Button>
      {q.data.length === 0 ? <Empty icon="📏" title="Sem medidas ainda" /> : (
        <>
          {fields.map(([k, label]) => {
            const pts = asc.filter((m) => m[k] != null).map((m) => ({ date: m.date, value: m[k] as number }));
            return pts.length >= 2 ? <Card key={k} title={<h3>{label}</h3>}><LineChart ariaLabel={label} unit=" cm" series={[{ label, color: 'var(--blue)', points: pts, dots: true }]} /></Card> : null;
          })}
          <Card title={<h3>Registros</h3>}>
            <div class="list">
              {q.data.map((m) => (
                <Row key={m.id} title={formatShortDate(m.date)}
                  meta={[...fields.filter(([k]) => m[k] != null).map(([k, l]) => `${l} ${fmt(m[k] as number, 1)} cm`), m.bodyFatPct != null ? `% gordura ${fmt(m.bodyFatPct, 1)} (${m.bodyFatMethod ?? 'método não informado'})` : ''].filter(Boolean).join(' · ')}
                  right={<button class="btn icon ghost" aria-label="Excluir medida" onClick={() => act(() => repo.db.delete('measurements', m.id), 'Removido')}>🗑</button>} />
              ))}
            </div>
          </Card>
          <p class="tiny faint">O FORGE não estima % de gordura por foto ou fórmula sem medição. Se informar, registre o método (bioimpedância, dobras etc.) — cada método tem margem de erro própria.</p>
        </>
      )}
    </>
  );
}


