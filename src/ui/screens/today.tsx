import { useServices, useQuery, act, go, toast, type Route } from '../state';
import { Bar, Button, Card, Empty, ErrorBox, Header, Icon, Kpi, Loading, MacroRow, Ring, Row, SectionTitle, Tag } from '../components';
import { openAddFood, openWhatToEat } from '../sheets/food';
import { openHunger, openMood, openSleep, openSteps, openWater, openWeight } from '../sheets/quick';
import { openAssistant } from '../sheets/assistant';
import { formatLongDate, greeting, today, hhmmToMinutes, nowMinutes, timeOf } from '../../core/dates';
import { adaptiveMessage } from '../../core/nutrition';
import { fmt, round } from '../../core/units';
import { totalSeconds } from '../../core/running';
import { formatDuration } from '../../core/dates';
import { speak } from '../../services/device';
import type { BriefSection } from '../../core/briefing';
import type { DoseStatus } from '../../core/context';
import type { PendingAction } from '../../data/engine';

export function TodayScreen({ route }: { route: Route }) {
  if (route.sub === 'medicamentos') return <MedsScreen />;
  if (route.sub === 'briefing') return <BriefScreen kind="briefing" />;
  if (route.sub === 'noite') return <BriefScreen kind="noite" />;
  return <TodayHome />;
}

function TodayHome() {
  const { repo, engine } = useServices();
  const q = useQuery(async () => {
    const ctx = await repo.buildContext();
    const actions = await engine.pendingActions();
    const reminders = await engine.reminders();
    return { ctx, actions, reminders };
  });
  if (q.error) return <div class="screen"><ErrorBox error={q.error} retry={q.reload} /></div>;
  if (!q.data) return <div class="screen"><Header title="Hoje" /><Loading rows={4} /></div>;
  const { ctx, actions, reminders } = q.data;
  const g = ctx.goal;
  const hour = new Date().getHours();
  const nm = nowMinutes();
  const nextReminders = reminders.filter((r) => hhmmToMinutes(r.time) >= nm).slice(0, 3);
  const kcalLeft = ctx.remaining.kcal;
  const morning = hour < 12;
  const evening = hour >= 19;

  return (
    <div class="screen stack">
      <Header
        title={`${greeting()}, ${ctx.profile.name}`}
        sub={<>{formatLongDate(ctx.date)} · <span class="lime">Dia {Math.max(ctx.journey.day, 1)}/{ctx.journey.totalDays}</span> · {ctx.journey.phase.name}</>}
        right={<button class="btn icon ghost" aria-label="Falar com FORGE AI" onClick={() => openAssistant(true)}><Icon name="mic" /></button>}
      />

      {actions.length > 0 && <ActionsCard actions={actions} />}
      {ctx.pendingProposals > 0 && (
        <Card class="accent" onClick={() => go('evolucao/revisao')} label="Abrir revisão semanal">
          <Row icon={<span class="avatar">🧭</span>} title="Revisão semanal pronta" meta={`${ctx.pendingProposals} proposta(s) aguardando sua decisão`} />
        </Card>
      )}

      {(morning || evening) && (
        <Card onClick={() => go(morning ? 'hoje/briefing' : 'hoje/noite')} label={morning ? 'Abrir briefing da manhã' : 'Abrir revisão da noite'}>
          <Row icon={<span class="avatar">{morning ? '☀️' : '🌙'}</span>} title={morning ? 'Briefing da manhã' : 'Revisão da noite'}
            meta={morning ? 'Plano do dia, metas e lembretes' : 'Como foi o dia e o que preparar para amanhã'} />
        </Card>
      )}

      <Card title={<h3>Energia do dia</h3>} action={<Tag kind="estimativa" />}>
        <div class="row" style={{ alignItems: 'center', gap: '1rem' }}>
          <Ring value={ctx.intake.kcal} max={g.kcal} label={`${round(ctx.intake.kcal)} de ${g.kcal} kcal`}>
            <div class="center">
              <div class="big num">{fmt(Math.abs(kcalLeft))}</div>
              <div class="tiny muted">{kcalLeft >= 0 ? 'kcal restantes' : 'kcal acima'}</div>
            </div>
          </Ring>
          <div class="grow col" style={{ gap: '0.45rem' }}>
            <MacroRow label="Proteína" value={ctx.intake.protein} goal={g.proteinG} color="var(--lime)" />
            <MacroRow label="Carbo" value={ctx.intake.carbs} goal={g.carbG} color="var(--blue)" />
            <MacroRow label="Gordura" value={ctx.intake.fat} goal={g.fatG} color="var(--orange)" />
            <MacroRow label="Fibras" value={ctx.intake.fiber} goal={g.fiberG} color="var(--purple, #b48cff)" />
          </div>
        </div>
        <p class="small muted" style={{ marginBottom: 0 }}>{ctx.mealsLogged ? adaptiveMessage(ctx.remaining, hour) : 'Nenhuma refeição registrada ainda hoje.'}</p>
        {ctx.intake.uncertain > 0 && <p class="tiny faint">{ctx.intake.uncertain} item(ns) com valor incerto (porção estimada ou dado incompleto).</p>}
      </Card>

      <Card title={<h3>Próxima refeição</h3>} action={<Button small variant="ghost" icon="spark" onClick={openWhatToEat}>O que comer?</Button>}>
        {ctx.nextMeal ? (
          <Row icon={<span class="avatar">🍽️</span>} title={`${ctx.nextMeal.label} · ${ctx.nextMeal.time}`} meta={`≈ ${fmt(ctx.nextMeal.kcal)} kcal sugeridas`}
            right={<Button small variant="primary" icon="plus" onClick={() => openAddFood({ slot: ctx.nextMeal!.slot as any })}>Registrar</Button>} />
        ) : (
          <Row icon={<span class="avatar">✅</span>} title="Refeições do dia concluídas ou fora do horário" right={<Button small icon="plus" onClick={() => openAddFood()}>Registrar</Button>} />
        )}
      </Card>

      <Card title={<h3>Água</h3>} action={<span class="small muted num">{fmt(ctx.waterMl)} / {fmt(ctx.waterGoal)} ml</span>}>
        <Bar value={ctx.waterMl} max={ctx.waterGoal} color="var(--water)" label="Água do dia" />
        <div class="row wrap" style={{ marginTop: '0.75rem', gap: '0.5rem' }}>
          {[200, 300, 500].map((ml) => (
            <Button key={ml} small onClick={async () => {
              const e = await act(() => repo.addWater(ml));
              if (e) toast(`+${ml} ml`, 'ok', { label: 'Desfazer', run: () => void repo.db.delete('water', e.id) });
            }}>+{ml} ml</Button>
          ))}
          <Button small variant="ghost" onClick={openWater}>Outro</Button>
        </div>
      </Card>

      <div class="grid2">
        <Card onClick={() => go('treino')} label="Abrir treino de hoje">
          <Kpi label="Musculação" value={ctx.workoutDay ? ctx.workoutDay.key : '—'}
            hint={ctx.workoutSession?.status === 'concluido' ? '✅ concluído' : ctx.workoutDay ? `${ctx.workoutDay.title} · ${ctx.settings.routine.workout}` : 'Descanso'} />
        </Card>
        <Card onClick={() => go('treino/corrida')} label="Abrir corrida">
          <Kpi label="Corrida" value={ctx.runToday ? '✅' : ctx.runWorkout ? formatDuration(totalSeconds(ctx.runWorkout)) : '—'}
            hint={ctx.runToday ? `${fmt(ctx.runToday.distanceM / 1000, 2)} km` : ctx.runWorkout ? `${ctx.isOptionalRunDay ? 'Opcional · ' : ''}${ctx.runWorkout.title}` : 'Sem corrida hoje'} />
        </Card>
      </div>

      <Card title={<h3>Medicamentos e suplementos</h3>} action={<a class="small" href="#/hoje/medicamentos">Tudo</a>}>
        <DoseList doses={[...ctx.meds, ...ctx.supplements.map((s) => ({ ...s, sup: true }))]} />
        {!ctx.meds.length && !ctx.supplements.length && <p class="small muted">Nada cadastrado. Configure em Perfil.</p>}
      </Card>

      <Card title={<h3>Como você está</h3>} action={<Tag kind="fato" />}>
        <div class="grid2">
          <button class="card tight pressable" onClick={openSleep}><Kpi label="Sono" value={ctx.sleep ? `${fmt(ctx.sleep.hours, 1)} h` : '—'} hint={ctx.sleep ? `qualidade ${ctx.sleep.quality ?? '—'}/5` : 'Registrar'} /></button>
          <button class="card tight pressable" onClick={openHunger}><Kpi label="Fome" value={ctx.hunger ? `${ctx.hunger.hunger}/10` : '—'} hint={ctx.hunger?.sweetCraving != null ? `doce ${ctx.hunger.sweetCraving}/10` : 'Registrar'} /></button>
          <button class="card tight pressable" onClick={openMood}><Kpi label="Energia" value={ctx.mood?.energy != null ? `${ctx.mood.energy}/10` : '—'} hint={ctx.mood?.stress != null ? `estresse ${ctx.mood.stress}/10` : 'Registrar'} /></button>
          <button class="card tight pressable" onClick={openSteps}><Kpi label="Passos" value={ctx.steps != null ? fmt(ctx.steps) : '—'} hint={ctx.steps != null ? 'hoje' : 'Registrar/importar'} /></button>
        </div>
        <div class={`notice`} style={{ marginTop: '0.75rem' }}>
          <strong>Recuperação: {ctx.recovery.level === 'ok' ? 'boa' : ctx.recovery.level}</strong>
          {ctx.recovery.reasons.length ? ` — ${ctx.recovery.reasons.join(', ')}.` : ' — baseada no que você registrou (sono, energia, dor, esforço).'}
          {ctx.recovery.level === 'baixa' && ' Considere treino leve ou técnica hoje; dor no peito, tontura ou falta de ar: pare e procure atendimento.'}
        </div>
      </Card>

      <Card onClick={openWeight} label="Registrar peso">
        <div class="row between">
          <Kpi label="Peso (média 7 dias)" value={ctx.weightAvg7 != null ? `${fmt(ctx.weightAvg7, 1)} kg` : '—'}
            hint={ctx.weightToday != null ? `Hoje: ${fmt(ctx.weightToday, 1)} kg` : 'Pese-se em jejum, após o banheiro'} />
          <Kpi label="Meta" value={`${fmt(ctx.profile.targetWeightKg, 1)} kg`} hint={ctx.weightForecast?.message ? 'ver previsão em Evolução' : undefined} />
        </div>
      </Card>

      {nextReminders.length > 0 && (
        <Card title={<h3>Próximos lembretes</h3>}>
          <div class="list">
            {nextReminders.map((r) => <Row key={r.id} icon={<span class="avatar"><Icon name="bell" /></span>} title={r.title} meta={`${r.time} · ${r.body}`} />)}
          </div>
        </Card>
      )}

      {ctx.lowStock.length > 0 && (
        <Card class="warn" onClick={() => go('nutricao/despensa')} label="Abrir despensa">
          <Row icon={<span class="avatar">🛒</span>} title="Itens acabando na despensa" meta={ctx.lowStock.slice(0, 4).map((p) => p.name).join(', ')} />
        </Card>
      )}

      {ctx.weather && (
        <p class="tiny faint center">Clima: {ctx.weather.description}, {fmt(ctx.weather.temperatureC)}°C (sensação {fmt(ctx.weather.apparentC)}°C) · {ctx.weather.source}</p>
      )}
    </div>
  );
}

function ActionsCard({ actions }: { actions: PendingAction[] }) {
  const { engine } = useServices();
  return (
    <Card class="accent" title={<h3>FORGE Autopilot sugere</h3>} action={<span class="badge lime">{actions.length}</span>}>
      <div class="col">
        {actions.map((a) => (
          <div key={a.id} class="col" style={{ gap: '0.4rem' }}>
            <strong>{a.title}</strong>
            <span class="small muted">{a.justification}</span>
            <div class="row">
              <Button small variant="primary" onClick={() => act(() => engine.decideAction(a.id, true), 'Aplicado')}>Aprovar</Button>
              <Button small variant="ghost" onClick={() => act(() => engine.decideAction(a.id, false), 'Mantido como está')}>Rejeitar</Button>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function DoseList({ doses }: { doses: (DoseStatus & { sup?: boolean })[] }) {
  const { repo } = useServices();
  const d = today();
  return (
    <div class="list">
      {doses.map((x) => {
        const label = x.taken ? 'Tomado' : x.skipped ? 'Pulado' : 'Pendente';
        const mark = async (status: 'tomado' | 'pulado') => {
          if (x.sup) await act(() => repo.logSupplement(x.id, d, x.time, status));
          else await act(() => repo.logMedication(x.id, d, x.time, status));
        };
        const undo = () => act(async () => {
          if (x.sup) await repo.db.delete('supplementLogs', `sl-${x.id}-${d}-${x.time}`);
          else await repo.undoMedication(x.id, d, x.time);
        });
        return (
          <div class="list-row" key={`${x.id}-${x.time}`}>
            <span class="avatar">{x.sup ? '🥤' : '💊'}</span>
            <div class="grow">
              <div style={{ fontWeight: 650 }}>{x.name}</div>
              <div class="meta">{x.time === '—' ? 'sem horário fixo' : x.time} · <span class={x.taken ? 'lime' : x.skipped ? 'orange' : ''}>{label}</span></div>
            </div>
            {x.taken || x.skipped ? (
              <Button small variant="ghost" aria-label={`Desfazer registro de ${x.name}`} onClick={undo}>Desfazer</Button>
            ) : (
              <div class="row" style={{ gap: '0.4rem' }}>
                <Button small variant="primary" icon="check" aria-label={`Marcar ${x.name} como tomado`} onClick={() => mark('tomado')}>Tomei</Button>
                <Button small variant="ghost" aria-label={`Pular ${x.name}`} onClick={() => mark('pulado')}>Pular</Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function MedsScreen() {
  const { repo } = useServices();
  const q = useQuery(() => repo.doseStatus(today()));
  return (
    <div class="screen stack">
      <Header title="Medicamentos" sub="Lembretes dos horários cadastrados" back="hoje" />
      <div class="notice">
        O FORGE apenas lembra os horários que você cadastrou e registra o que você marcou. Ele nunca sugere, calcula ou altera doses.
        Qualquer mudança deve ser feita com seu médico.
      </div>
      {q.error && <ErrorBox error={q.error} retry={q.reload} />}
      {!q.data ? <Loading /> : (
        <>
          <Card title={<h3>Medicamentos</h3>}>
            {q.data.meds.length ? <DoseList doses={q.data.meds} /> : <Empty title="Nenhum medicamento ativo" text="Cadastre em Perfil → Medicamentos." />}
            {q.data.medications.map((m) => (m.stock != null && m.lowStockAt != null && m.stock <= m.lowStockAt ? (
              <p key={m.id} class="small orange">Estoque baixo de {m.name}: {m.stock} restante(s).</p>
            ) : null))}
          </Card>
          <Card title={<h3>Suplementos</h3>}>
            {q.data.sups.length ? <DoseList doses={q.data.sups.map((s) => ({ ...s, sup: true }))} /> : <Empty title="Nenhum suplemento ativo" />}
            <p class="tiny faint">Para somar whey às calorias do dia, registre-o como alimento (Nutrição → adicionar) após informar os valores do rótulo no Perfil.</p>
          </Card>
          <Button block onClick={() => go('perfil/medicamentos')} icon="edit">Editar cadastro</Button>
        </>
      )}
    </div>
  );
}

function BriefScreen({ kind }: { kind: 'briefing' | 'noite' }) {
  const { repo, engine } = useServices();
  const q = useQuery(async () => {
    if (kind === 'noite') return engine.buildNightReview();
    const stored = await repo.db.get<{ id: string; value: BriefSection[] }>('kv', `briefing-${today()}`);
    if (stored) return stored.value;
    await engine.runAutopilot('manual', 'briefing');
    return (await repo.db.get<{ id: string; value: BriefSection[] }>('kv', `briefing-${today()}`))?.value ?? [];
  });
  const speakAll = async () => {
    speak((q.data ?? []).map((s) => `${s.title}. ${s.lines.join(' ')}`).join(' '));
  };
  return (
    <div class="screen stack">
      <Header title={kind === 'briefing' ? 'Briefing da manhã' : 'Revisão da noite'} sub={`${formatLongDate(today())} · ${timeOf(Date.now())}`} back="hoje"
        right={<button class="btn icon ghost" aria-label="Ouvir em voz alta" onClick={speakAll}><Icon name="mic" /></button>} />
      {q.error && <ErrorBox error={q.error} retry={q.reload} />}
      {!q.data ? <Loading rows={4} /> : q.data.length === 0 ? <Empty title="Sem dados suficientes ainda" /> : q.data.map((s, i) => (
        <Card key={i} title={<h3>{s.icon} {s.title}</h3>} action={<Tag kind={s.kind} />}>
          <ul style={{ margin: 0, paddingLeft: '1.1rem' }} class="small">
            {s.lines.map((l, j) => <li key={j} style={{ marginBottom: '0.25rem' }}>{l}</li>)}
          </ul>
        </Card>
      ))}
      {kind === 'noite' && (
        <Card title={<h3>Reflexão rápida (opcional)</h3>}>
          <div class="row wrap">
            <Button small onClick={openMood}>Energia/estresse</Button>
            <Button small onClick={openHunger}>Fome</Button>
            <Button small onClick={() => openAddFood()}>Registrar refeição esquecida</Button>
          </div>
        </Card>
      )}
      <SectionTitle>Fonte</SectionTitle>
      <p class="tiny faint">Gerado localmente a partir dos seus registros e do planejamento atual. Nenhum dado sai do aparelho.</p>
    </div>
  );
}
