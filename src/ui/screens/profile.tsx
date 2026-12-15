import { useState } from 'preact/hooks';
import { useServices, useQuery, act, go, toast, type Route } from '../state';
import { Button, Card, Empty, ErrorBox, Field, Header, Icon, Loading, NumberInput, Row, SectionTitle, Segmented, Tag, ToggleRow } from '../components';
import { DataScreen, SecurityScreen, HealthScreen, DiagnosticsScreen, AboutScreen, FoodDbScreen } from './profile-data';
import { formatRelative, today, weekdayShort } from '../../core/dates';
import { fmt } from '../../core/units';
import { TASKS, nextRun, policy } from '../../core/autopilot';
import { bmrMifflin } from '../../core/nutrition';
import { beginnerPlan } from '../../core/training';
import { remindersToICS } from '../../core/reminders';
import { download, notificationsSupported, requestNotificationPermission } from '../../services/device';
import { uid } from '../../data/uid';
import type { AppSettings, AutopilotRun, AutonomyMode, GoalType, MealSlotConfig, Medication, MemoryItem, NotificationCategory, NutritionGoal, Supplement, UserProfile } from '../../core/types';

export function ProfileScreen({ route }: { route: Route }) {
  switch (route.sub) {
    case 'dados-pessoais': return <PersonalScreen />;
    case 'metas': return <GoalsScreen />;
    case 'rotina': return <RoutineScreen />;
    case 'medicamentos': return <MedsEditScreen />;
    case 'notificacoes': return <NotificationsScreen />;
    case 'autopilot': return <AutopilotScreen />;
    case 'memoria': return <MemoryScreen />;
    case 'saude': return <HealthScreen />;
    case 'seguranca': return <SecurityScreen />;
    case 'dados': return <DataScreen />;
    case 'alimentos': return <FoodDbScreen />;
    case 'diagnostico': return <DiagnosticsScreen />;
    case 'sobre': return <AboutScreen />;
    default: return <ProfileHome />;
  }
}

function ProfileHome() {
  const { repo } = useServices();
  const q = useQuery(async () => ({ p: await repo.profile(), s: await repo.settings(), w: await repo.currentWeight(), days: await repo.daysSinceStart() }));
  if (q.error) return <div class="screen"><ErrorBox error={q.error} retry={q.reload} /></div>;
  if (!q.data) return <div class="screen"><Header title="Perfil" /><Loading rows={4} /></div>;
  const { p, s, w } = q.data;
  const item = (icon: string, title: string, meta: string, path: string) => <Row icon={<span class="avatar">{icon}</span>} title={title} meta={meta} onClick={() => go(`perfil/${path}`)} />;
  return (
    <div class="screen stack">
      <Header title={p.name} sub={`${p.age} anos · ${p.heightCm} cm · ${fmt(w, 1)} kg → ${fmt(p.targetWeightKg, 1)} kg`} />
      <Card>
        <div class="list">
          {item('👤', 'Dados pessoais e objetivo', `${goalLabel(p.goal)} · ciclo de ${p.cycleDays} dias`, 'dados-pessoais')}
          {item('🎯', 'Metas nutricionais', 'Cálculo transparente, ajustes manuais', 'metas')}
          {item('🕒', 'Rotina e refeições', `Acorda ${s.routine.wake} · treino ${s.routine.workout} · dorme ${s.routine.sleep}`, 'rotina')}
          {item('💊', 'Medicamentos e suplementos', 'Somente lembretes, nunca doses', 'medicamentos')}
        </div>
      </Card>
      <Card>
        <div class="list">
          {item('⚙️', 'FORGE Autopilot', `Modo ${autonomyLabel(s.autonomy)}`, 'autopilot')}
          {item('🔔', 'Notificações', s.notifications.enabled ? 'Ativas' : 'Desativadas', 'notificacoes')}
          {item('🧠', 'Memória local', s.memoryEnabled ? 'Ativa · ver e editar' : 'Desativada', 'memoria')}
          {item('❤️', 'Apple Saúde', s.lastHealthSync ? `Último: ${formatRelative(s.lastHealthSync)}` : 'Importar passos, sono, peso…', 'saude')}
        </div>
      </Card>
      <Card>
        <div class="list">
          {item('🔒', 'Privacidade e segurança', s.security.lockEnabled ? 'Bloqueio ativo' : 'Bloqueio desativado', 'seguranca')}
          {item('💾', 'Dados, backup e exportação', s.lastBackupAt ? `Último backup: ${formatRelative(s.lastBackupAt)}` : 'Nenhum backup exportado', 'dados')}
          {item('🥗', 'Base de alimentos', 'TACO 4ª ed. + IBGE · licenças', 'alimentos')}
          {item('🩺', 'Diagnóstico', 'Logs técnicos sem dados de saúde', 'diagnostico')}
          {item('ℹ️', 'Sobre o FORGE', 'Versão, novidades, limitações', 'sobre')}
        </div>
      </Card>
      <Card title={<h3>Aparência</h3>}>
        <Segmented label="Tema" value={s.theme} onChange={(theme) => act(() => repo.saveSettings({ theme }))} options={[{ value: 'escuro', label: 'Escuro' }, { value: 'claro', label: 'Claro' }, { value: 'sistema', label: 'Sistema' }]} />
        <ToggleRow title="Vibração (haptics)" checked={s.haptics} onChange={(haptics) => act(() => repo.saveSettings({ haptics }))} />
        <ToggleRow title="Respostas por voz do FORGE AI" checked={s.voiceFeedback} onChange={(voiceFeedback) => act(() => repo.saveSettings({ voiceFeedback }))} />
        <p class="tiny faint">O tamanho do texto acompanha o ajuste do iPhone (Ajustes → Tela e Brilho → Tamanho do Texto).</p>
      </Card>
    </div>
  );
}

const goalLabel = (g: GoalType) => ({ recomposicao: 'Recomposição corporal', perda: 'Perda de gordura', manutencao: 'Manutenção', ganho: 'Ganho de massa' })[g];
const autonomyLabel = (a: AutonomyMode) => ({ manual: 'manual', assistida: 'assistida', automatica: 'automática' })[a];

// ------------------------------------------------------------------ dados pessoais
function PersonalScreen() {
  const { repo } = useServices();
  const q = useQuery(() => repo.profile());
  if (!q.data) return <div class="screen"><Header title="Dados pessoais" back="perfil" /><Loading /></div>;
  return <PersonalForm p={q.data} save={async (patch, recalc) => {
    await act(async () => {
      await repo.saveProfile(patch);
      if (recalc) await repo.recalcGoal('Dados pessoais atualizados', 'calculado');
    }, recalc ? 'Perfil salvo e metas recalculadas' : 'Perfil salvo');
    go('perfil');
  }} />;
}

function PersonalForm({ p, save }: { p: UserProfile; save: (patch: Partial<UserProfile>, recalc: boolean) => void }) {
  const [f, setF] = useState(p);
  const set = <K extends keyof UserProfile>(k: K, v: UserProfile[K]) => setF({ ...f, [k]: v });
  const changedCalc = f.age !== p.age || f.heightCm !== p.heightCm || f.sex !== p.sex || f.goal !== p.goal || f.baseActivityFactor !== p.baseActivityFactor;
  return (
    <div class="screen stack">
      <Header title="Dados pessoais" back="perfil" />
      <Card>
        <div class="col">
          <Field label="Nome"><input class="input" value={f.name} onInput={(e) => set('name', e.currentTarget.value)} /></Field>
          <div class="grid2">
            <Field label="Idade"><NumberInput value={f.age} onChange={(v) => set('age', v ?? f.age)} label="idade" /></Field>
            <Field label="Altura (cm)"><NumberInput value={f.heightCm} onChange={(v) => set('heightCm', v ?? f.heightCm)} label="altura" /></Field>
          </div>
          <Field label="Sexo (para a fórmula de gasto basal)"><Segmented value={f.sex} onChange={(v) => set('sex', v)} options={[{ value: 'masculino', label: 'Masculino' }, { value: 'feminino', label: 'Feminino' }]} /></Field>
          <div class="grid2">
            <Field label="Peso inicial (kg)"><NumberInput value={f.weightKg} onChange={(v) => set('weightKg', v ?? f.weightKg)} step={0.1} label="peso inicial" /></Field>
            <Field label="Peso desejado (kg)"><NumberInput value={f.targetWeightKg} onChange={(v) => set('targetWeightKg', v ?? f.targetWeightKg)} step={0.1} label="peso desejado" /></Field>
          </div>
          <Field label="Objetivo">
            <select class="input" value={f.goal} onChange={(e) => set('goal', e.currentTarget.value as GoalType)}>
              {(['recomposicao', 'perda', 'manutencao', 'ganho'] as GoalType[]).map((g) => <option key={g} value={g}>{goalLabel(g)}</option>)}
            </select>
          </Field>
          <div class="grid2">
            <Field label="Início do ciclo"><input class="input" type="date" value={f.cycleStart} onInput={(e) => set('cycleStart', e.currentTarget.value)} /></Field>
            <Field label="Duração (dias)"><NumberInput value={f.cycleDays} onChange={(v) => set('cycleDays', Math.max(14, v ?? 60))} label="dias do ciclo" /></Field>
          </div>
          <Field label="Fator de atividade sem exercício" hint="1,2 sedentário (trabalho sentado) · 1,375 levemente ativo">
            <NumberInput value={f.baseActivityFactor} onChange={(v) => set('baseActivityFactor', Math.min(1.6, Math.max(1.1, v ?? 1.2)))} step={0.025} label="fator de atividade" />
          </Field>
          <Field label="Alergias/intolerâncias"><input class="input" value={f.allergies} onInput={(e) => set('allergies', e.currentTarget.value)} placeholder="Nenhuma informada" /></Field>
          <Field label="Lesões ou limitações"><input class="input" value={f.injuries} onInput={(e) => set('injuries', e.currentTarget.value)} placeholder="Nenhuma informada" /></Field>
          <Field label="Alimentos preferidos (vírgula)"><input class="input" value={f.foodPreferences.join(', ')} onInput={(e) => set('foodPreferences', e.currentTarget.value.split(',').map((x) => x.trim()).filter(Boolean))} /></Field>
          <Field label="Relógio/dispositivo"><input class="input" value={f.watch} onInput={(e) => set('watch', e.currentTarget.value)} placeholder="Ex.: Apple Watch" /></Field>
          <Button variant="primary" block onClick={() => save(f, changedCalc)}>Salvar{changedCalc ? ' e recalcular metas' : ''}</Button>
        </div>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ metas
function GoalsScreen() {
  const { repo } = useServices();
  const q = useQuery(async () => ({ goal: await repo.goalFor(today()), history: (await repo.goals()).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)), s: await repo.settings(), p: await repo.profile(), w: await repo.currentWeight() }));
  const [edit, setEdit] = useState<null | Pick<NutritionGoal, 'kcal' | 'proteinG' | 'fatG' | 'carbG' | 'fiberG' | 'waterMl'>>(null);
  if (q.error) return <div class="screen"><ErrorBox error={q.error} retry={q.reload} /></div>;
  if (!q.data) return <div class="screen"><Header title="Metas" back="perfil" /><Loading /></div>;
  const { goal: g, history, s, p, w } = q.data;
  const b = g.breakdown;
  return (
    <div class="screen stack">
      <Header title="Metas nutricionais" sub={`Vigente desde ${g.from} · ${g.source}`} back="perfil" />
      <Card title={<h3>Metas de hoje</h3>}>
        <div class="grid3">
          <div class="kpi"><span class="label">Calorias</span><span class="value">{fmt(g.kcal)}</span></div>
          <div class="kpi"><span class="label">Proteína</span><span class="value">{fmt(g.proteinG)} g</span></div>
          <div class="kpi"><span class="label">Carbo</span><span class="value">{fmt(g.carbG)} g</span></div>
          <div class="kpi"><span class="label">Gordura</span><span class="value">{fmt(g.fatG)} g</span></div>
          <div class="kpi"><span class="label">Fibras</span><span class="value">{fmt(g.fiberG)} g</span></div>
          <div class="kpi"><span class="label">Água</span><span class="value">{fmt(g.waterMl)} ml</span></div>
        </div>
        <p class="small muted">{g.reason}</p>
      </Card>
      <Card title={<h3>Como calculamos</h3>} action={<Tag kind="estimativa" />}>
        {b ? (
          <ol class="small" style={{ paddingLeft: '1.1rem', margin: 0 }}>
            <li>Gasto basal (Mifflin-St Jeor, {p.sex}, {p.age} anos, {p.heightCm} cm, {fmt(w, 1)} kg): <b>{fmt(b.bmr)} kcal</b>{p.heightCm === 175 && p.age === 19 && Math.abs(w - 80) < 0.05 ? ` (confere com o valor informado de ${fmt(bmrMifflin(p.sex, 80, 175, 19))})` : ''}.</li>
            <li>× fator sem exercício {fmt(b.baseFactor, 3)} = <b>{fmt(b.baseline)} kcal</b>.</li>
            <li>+ exercício planejado (média/dia, líquido): <b>{fmt(b.exerciseDaily)} kcal</b> → gasto estimado <b>{fmt(b.tdee)} kcal</b>.</li>
            <li>− déficit de {fmt(b.deficit)} kcal{b.floorApplied ? ' (limitado: nunca abaixo do gasto basal)' : ''} = <b>{fmt(g.kcal)} kcal</b>.</li>
            <li>Proteína {fmt(b.proteinPerKg, 1)} g/kg · gordura {fmt(b.fatPerKg, 1)} g/kg (mín. 20% das kcal) · carboidrato = restante · fibras ≥ 25 g ou 14 g/1000 kcal.</li>
          </ol>
        ) : <p class="small muted">Meta definida manualmente/revisão semanal.</p>}
        <p class="tiny faint">Fórmulas populacionais têm erro típico de ±10%. Por isso o FORGE ajusta pela tendência real do peso médio (revisão semanal), nunca por uma pesagem isolada.</p>
      </Card>
      <Card title={<h3>Parâmetros</h3>}>
        <div class="col">
          <Field label="Déficit diário (kcal)" hint="Recomposição: 300–500"><NumberInput value={s.deficitKcal} onChange={(v) => act(() => repo.saveSettings({ deficitKcal: Math.min(750, Math.max(0, v ?? 400)) }))} step={50} label="déficit" /></Field>
          <div class="grid2">
            <Field label="Proteína (g/kg)"><NumberInput value={s.proteinPerKg} onChange={(v) => act(() => repo.saveSettings({ proteinPerKg: Math.min(2.4, Math.max(1.2, v ?? 1.8)) }))} step={0.1} label="proteína por kg" /></Field>
            <Field label="Gordura (g/kg)"><NumberInput value={s.fatPerKg} onChange={(v) => act(() => repo.saveSettings({ fatPerKg: Math.min(1.2, Math.max(0.5, v ?? 0.8)) }))} step={0.1} label="gordura por kg" /></Field>
          </div>
          <Button variant="primary" onClick={() => act(() => repo.recalcGoal('Recálculo manual com parâmetros atuais', 'calculado'), 'Metas recalculadas')}>Recalcular com estes parâmetros</Button>
        </div>
      </Card>
      <Card title={<h3>Definir manualmente</h3>}>
        {!edit ? <Button block variant="ghost" icon="edit" onClick={() => setEdit({ kcal: g.kcal, proteinG: g.proteinG, fatG: g.fatG, carbG: g.carbG, fiberG: g.fiberG, waterMl: g.waterMl })}>Editar valores</Button> : (
          <div class="col">
            <div class="grid2">
              {(['kcal', 'proteinG', 'carbG', 'fatG', 'fiberG', 'waterMl'] as const).map((k) => (
                <Field key={k} label={{ kcal: 'Calorias', proteinG: 'Proteína (g)', carbG: 'Carbo (g)', fatG: 'Gordura (g)', fiberG: 'Fibras (g)', waterMl: 'Água (ml)' }[k]}>
                  <NumberInput value={edit[k]} onChange={(v) => setEdit({ ...edit, [k]: v ?? 0 })} label={k} />
                </Field>
              ))}
            </div>
            <p class="tiny faint">Calorias pelos macros: {fmt(edit.proteinG * 4 + edit.carbG * 4 + edit.fatG * 9)} kcal.</p>
            {edit.kcal < (b?.bmr ?? 1500) && <div class="notice" style={{ borderColor: 'var(--orange)' }}>Abaixo do gasto basal estimado. Dietas muito restritivas prejudicam treino, humor e massa muscular; prefira acompanhamento profissional.</div>}
            <div class="grid2">
              <Button variant="ghost" onClick={() => setEdit(null)}>Cancelar</Button>
              <Button variant="primary" onClick={async () => { await act(() => repo.setManualGoal(today(), edit, 'Definida manualmente pelo usuário'), 'Meta salva'); setEdit(null); }}>Salvar</Button>
            </div>
          </div>
        )}
      </Card>
      <SectionTitle>Histórico de metas</SectionTitle>
      <Card><div class="list">{history.slice(0, 12).map((h) => <Row key={h.id} title={`${fmt(h.kcal)} kcal · P ${fmt(h.proteinG)} g · água ${fmt(h.waterMl)} ml`} meta={`desde ${h.from} · ${h.source} · ${h.reason}`} />)}</div></Card>
    </div>
  );
}

// ------------------------------------------------------------------ rotina
function RoutineScreen() {
  const { repo } = useServices();
  const q = useQuery(() => repo.settings());
  if (!q.data) return <div class="screen"><Header title="Rotina" back="perfil" /><Loading /></div>;
  return <RoutineForm s={q.data} />;
}

function RoutineForm({ s }: { s: AppSettings }) {
  const { repo } = useServices();
  const [r, setR] = useState(s.routine);
  const [slots, setSlots] = useState<MealSlotConfig[]>(s.mealSlots);
  const time = (label: string, k: 'wake' | 'sleep' | 'workout' | 'workStart' | 'workEnd') => (
    <Field label={label}><input class="input" type="time" value={r[k]} onInput={(e) => setR({ ...r, [k]: e.currentTarget.value })} /></Field>
  );
  const days = (k: 'trainingDays' | 'runDays') => (
    <div class="chips" style={{ flexWrap: 'wrap' }}>
      {[1, 2, 3, 4, 5, 6, 0].map((d) => <button key={d} class={`chip ${r[k].includes(d) ? 'on' : ''}`} aria-pressed={r[k].includes(d)} onClick={() => setR({ ...r, [k]: r[k].includes(d) ? r[k].filter((x) => x !== d) : [...r[k], d].sort() })}>{weekdayShort(d)}</button>)}
    </div>
  );
  const shareSum = slots.filter((x) => x.enabled).reduce((a, x) => a + x.share, 0);
  return (
    <div class="screen stack">
      <Header title="Rotina e refeições" back="perfil" />
      <Card title={<h3>Horários</h3>}>
        <div class="grid2">{time('Acordar', 'wake')}{time('Dormir', 'sleep')}{time('Início do trabalho', 'workStart')}{time('Fim do trabalho', 'workEnd')}{time('Treino', 'workout')}
          <Field label="Duração do treino (min)"><NumberInput value={r.workoutMinutes} onChange={(v) => setR({ ...r, workoutMinutes: v ?? 60 })} label="duração" /></Field>
        </div>
      </Card>
      <Card title={<h3>Dias de musculação</h3>}>{days('trainingDays')}</Card>
      <Card title={<h3>Dias de corrida</h3>}>
        {days('runDays')}
        <Field label="Dia opcional (3ª sessão)">
          <select class="input" value={r.optionalRunDay ?? ''} onChange={(e) => setR({ ...r, optionalRunDay: e.currentTarget.value === '' ? null : Number(e.currentTarget.value) })}>
            <option value="">Nenhum</option>
            {[0, 1, 2, 3, 4, 5, 6].map((d) => <option key={d} value={d}>{weekdayShort(d)}</option>)}
          </select>
        </Field>
      </Card>
      <Card title={<h3>Refeições</h3>} action={<span class={`tiny ${Math.abs(shareSum - 1) > 0.05 ? 'orange' : 'muted'}`}>{fmt(shareSum * 100)}% das kcal</span>}>
        {slots.map((m, i) => (
          <div key={m.slot} class="row" style={{ marginBottom: '0.5rem' }}>
            <input type="checkbox" checked={m.enabled} aria-label={`Ativar ${m.label}`} onChange={(e) => setSlots(slots.map((x, j) => (j === i ? { ...x, enabled: e.currentTarget.checked } : x)))} />
            <span class="grow small" style={{ fontWeight: 600 }}>{m.label}{m.optional ? ' (opcional)' : ''}</span>
            <input class="input" type="time" style={{ width: '6.5rem' }} value={m.time} aria-label={`Horário ${m.label}`} onInput={(e) => setSlots(slots.map((x, j) => (j === i ? { ...x, time: e.currentTarget.value } : x)))} />
            <input class="input num" style={{ width: '4rem' }} inputMode="numeric" value={Math.round(m.share * 100)} aria-label={`Percentual de calorias ${m.label}`} onInput={(e) => setSlots(slots.map((x, j) => (j === i ? { ...x, share: (Number(e.currentTarget.value) || 0) / 100 } : x)))} />
            <span class="tiny muted">%</span>
          </div>
        ))}
        <p class="tiny faint">Percentuais guiam as sugestões; o FORGE normaliza o total automaticamente.</p>
      </Card>
      <Button variant="primary" block onClick={async () => {
        await act(async () => {
          await repo.saveSettings({ routine: r, mealSlots: [...slots].sort((a, b) => a.time.localeCompare(b.time)), notifications: { ...s.notifications, quietHours: { start: r.sleep, end: r.wake } } });
          const trainingChanged = r.trainingDays.join() !== s.routine.trainingDays.join() || r.runDays.join() !== s.routine.runDays.join() || r.optionalRunDay !== s.routine.optionalRunDay;
          if (trainingChanged) {
            const plan = await repo.activePlan();
            if (plan) {
              const np = beginnerPlan(plan.startedOn, r.trainingDays);
              await repo.db.put('workoutPlans', { ...plan, days: np.days });
            }
            await repo.recalcGoal('Rotina de treino alterada', 'calculado');
          }
        }, 'Rotina salva');
        go('perfil');
      }}>Salvar rotina</Button>
    </div>
  );
}

// ------------------------------------------------------------------ medicamentos e suplementos
function MedsEditScreen() {
  const { repo } = useServices();
  const q = useQuery(async () => ({ meds: await repo.db.getAll<Medication>('medications'), sups: await repo.db.getAll<Supplement>('supplements') }));
  if (!q.data) return <div class="screen"><Header title="Medicamentos" back="perfil" /><Loading /></div>;
  return (
    <div class="screen stack">
      <Header title="Medicamentos e suplementos" back="perfil" />
      <div class="notice"><b>O FORGE não é um aplicativo médico.</b> Ele apenas lembra horários e registra o que você marcou. Nunca calcula, sugere ou altera doses, e nenhum modo de autonomia mexe nesta seção.</div>
      <SectionTitle action={<Button small icon="plus" onClick={() => act(() => repo.db.put<Medication>('medications', { id: uid('med-'), name: 'Novo medicamento', dose: 'conforme prescrição', times: ['08:00'], active: true }))}>Adicionar</Button>}>Medicamentos</SectionTitle>
      {q.data.meds.map((m) => <MedForm key={m.id} m={m} />)}
      <SectionTitle action={<Button small icon="plus" onClick={() => act(() => repo.db.put<Supplement>('supplements', { id: uid('sup-'), name: 'Novo suplemento', servingG: 5, times: [], active: true }))}>Adicionar</Button>}>Suplementos</SectionTitle>
      {q.data.sups.map((s) => <SupForm key={s.id} s={s} />)}
    </div>
  );
}

function TimesInput({ times, onChange }: { times: string[]; onChange: (t: string[]) => void }) {
  return (
    <div class="row wrap">
      {times.map((t, i) => (
        <div key={i} class="row" style={{ gap: '0.2rem' }}>
          <input class="input" type="time" style={{ width: '6.5rem' }} value={t} aria-label={`Horário ${i + 1}`} onInput={(e) => onChange(times.map((x, j) => (j === i ? e.currentTarget.value : x)))} />
          <button class="btn icon ghost" aria-label="Remover horário" onClick={() => onChange(times.filter((_, j) => j !== i))}><Icon name="close" /></button>
        </div>
      ))}
      <Button small variant="ghost" icon="plus" onClick={() => onChange([...times, '12:00'])}>Horário</Button>
    </div>
  );
}

function MedForm({ m }: { m: Medication }) {
  const { repo } = useServices();
  const [f, setF] = useState(m);
  return (
    <Card>
      <div class="col">
        <Field label="Nome"><input class="input" value={f.name} onInput={(e) => setF({ ...f, name: e.currentTarget.value })} /></Field>
        <Field label="Dose (texto da sua prescrição)" hint="Apenas exibida; nunca calculada"><input class="input" value={f.dose} onInput={(e) => setF({ ...f, dose: e.currentTarget.value })} /></Field>
        <Field label="Horários dos lembretes"><TimesInput times={f.times} onChange={(times) => setF({ ...f, times })} /></Field>
        <div class="grid2">
          <Field label="Estoque (unid.)"><NumberInput value={f.stock ?? null} onChange={(v) => setF({ ...f, stock: v ?? undefined })} label="estoque" /></Field>
          <Field label="Avisar com"><NumberInput value={f.lowStockAt ?? null} onChange={(v) => setF({ ...f, lowStockAt: v ?? undefined })} label="aviso de estoque" /></Field>
        </div>
        <ToggleRow title="Ativo" checked={f.active} onChange={(active) => setF({ ...f, active })} />
        <div class="grid2">
          <Button variant="danger" icon="trash" onClick={() => act(async () => { if (confirm(`Excluir ${m.name}? O histórico de registros é mantido.`)) await repo.db.delete('medications', m.id); })}>Excluir</Button>
          <Button variant="primary" onClick={() => act(() => repo.db.put('medications', { ...f, name: f.name.trim() || m.name }), 'Salvo')}>Salvar</Button>
        </div>
      </div>
    </Card>
  );
}

function SupForm({ s }: { s: Supplement }) {
  const { repo } = useServices();
  const [f, setF] = useState(s);
  return (
    <Card>
      <div class="col">
        <Field label="Nome"><input class="input" value={f.name} onInput={(e) => setF({ ...f, name: e.currentTarget.value })} /></Field>
        <div class="grid2">
          <Field label="Porção (g)"><NumberInput value={f.servingG} onChange={(v) => setF({ ...f, servingG: v ?? 0 })} label="porção" /></Field>
          <Field label="Estoque (porções)"><NumberInput value={f.stock ?? null} onChange={(v) => setF({ ...f, stock: v ?? undefined })} label="estoque" /></Field>
        </div>
        <Field label="Horários (opcional)"><TimesInput times={f.times} onChange={(times) => setF({ ...f, times })} /></Field>
        <div class="tiny muted">Valores por porção conforme o rótulo do SEU produto (deixe vazio se não souber):</div>
        <div class="grid2">
          <Field label="kcal"><NumberInput value={f.kcalPerServing ?? null} onChange={(v) => setF({ ...f, kcalPerServing: v ?? undefined })} label="kcal por porção" /></Field>
          <Field label="Proteína (g)"><NumberInput value={f.proteinPerServing ?? null} onChange={(v) => setF({ ...f, proteinPerServing: v ?? undefined })} label="proteína por porção" /></Field>
          <Field label="Carbo (g)"><NumberInput value={f.carbsPerServing ?? null} onChange={(v) => setF({ ...f, carbsPerServing: v ?? undefined })} label="carboidrato por porção" /></Field>
          <Field label="Gordura (g)"><NumberInput value={f.fatPerServing ?? null} onChange={(v) => setF({ ...f, fatPerServing: v ?? undefined })} label="gordura por porção" /></Field>
        </div>
        <ToggleRow title="Ativo" checked={f.active} onChange={(active) => setF({ ...f, active })} />
        <div class="grid2">
          <Button variant="danger" icon="trash" onClick={() => act(async () => { if (confirm(`Excluir ${s.name}?`)) await repo.db.delete('supplements', s.id); })}>Excluir</Button>
          <Button variant="primary" onClick={() => act(async () => { await repo.db.put('supplements', f); await repo.reloadFoods(); }, 'Salvo')}>Salvar</Button>
        </div>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ notificações
const CAT_LABEL: Record<NotificationCategory, string> = { treino: 'Treino e corrida', agua: 'Água', refeicoes: 'Refeições', medicamentos: 'Medicamentos', suplementos: 'Suplementos', planejamento: 'Planejamento (briefing/revisão)', progresso: 'Progresso e conquistas', compras: 'Compras', registros: 'Registros (peso, sono, fome)' };

function NotificationsScreen() {
  const { repo, engine } = useServices();
  const q = useQuery(async () => ({ s: await repo.settings(), reminders: await engine.reminders() }));
  if (!q.data) return <div class="screen"><Header title="Notificações" back="perfil" /><Loading /></div>;
  const { s, reminders } = q.data;
  const n = s.notifications;
  const save = (patch: Partial<AppSettings['notifications']>) => act(async () => { await repo.saveSettings({ notifications: { ...n, ...patch } }); await engine.runAutopilot('manual', 'lembretes'); });
  const perm = notificationsSupported() ? Notification.permission : 'unsupported';
  return (
    <div class="screen stack">
      <Header title="Notificações" back="perfil" />
      <div class="notice">
        <b>Como funciona no iPhone:</b> apps web instalados na Tela de Início (iOS 16.4+) podem mostrar notificações enquanto o FORGE está aberto ou em segundo plano recente. Para alarmes 100% confiáveis com o app fechado, exporte os lembretes para o <b>Calendário</b> (botão abaixo) — eles tocam como alertas nativos, sem servidor e sem custo.
      </div>
      <Card>
        <ToggleRow title="Ativar notificações" desc={perm === 'denied' ? 'Bloqueadas nos Ajustes do iPhone' : perm === 'unsupported' ? 'Indisponível neste navegador (instale na Tela de Início)' : undefined} checked={n.enabled} onChange={async (v) => {
          if (v && perm !== 'granted') {
            const r = await requestNotificationPermission();
            if (r !== 'granted') { toast('Permissão não concedida. Os lembretes continuam visíveis dentro do app.', 'info'); }
          }
          await save({ enabled: v });
        }} />
        <div class="grid2" style={{ marginTop: '0.5rem' }}>
          <Field label="Silêncio a partir de"><input class="input" type="time" value={n.quietHours.start} onChange={(e) => save({ quietHours: { ...n.quietHours, start: e.currentTarget.value } })} /></Field>
          <Field label="até"><input class="input" type="time" value={n.quietHours.end} onChange={(e) => save({ quietHours: { ...n.quietHours, end: e.currentTarget.value } })} /></Field>
          <Field label="Máximo por dia"><NumberInput value={n.maxPerDay} onChange={(v) => save({ maxPerDay: Math.max(1, Math.min(30, v ?? 12)) })} label="máximo por dia" /></Field>
          <Field label="Água a cada (min)"><NumberInput value={n.waterIntervalMin} onChange={(v) => save({ waterIntervalMin: Math.max(30, Math.min(240, v ?? 90)) })} label="intervalo de água" /></Field>
        </div>
      </Card>
      <Card title={<h3>Categorias</h3>}>
        {(Object.keys(CAT_LABEL) as NotificationCategory[]).map((c) => <ToggleRow key={c} title={CAT_LABEL[c]} checked={n.categories[c]} onChange={(v) => save({ categories: { ...n.categories, [c]: v } })} />)}
      </Card>
      <Card title={<h3>Lembretes de hoje ({reminders.length})</h3>}>
        <div class="list">{reminders.map((r) => <Row key={r.id} title={`${r.time} · ${r.title}`} meta={r.body} />)}</div>
        {!reminders.length && <p class="small muted">Nenhum lembrete hoje com as categorias atuais.</p>}
      </Card>
      <Button block icon="download" onClick={() => act(async () => {
        const ics = remindersToICS(reminders, today(), { days: 1 });
        download(new Blob([ics], { type: 'text/calendar;charset=utf-8' }), 'forge-lembretes.ics');
      })}>Exportar lembretes para o Calendário (.ics)</Button>
      <p class="tiny faint">O arquivo .ics cria eventos diários recorrentes com alerta no horário. Abra-o no iPhone e toque em "Adicionar Todos". Para alterar, apague o calendário importado e exporte de novo.</p>
    </div>
  );
}

// ------------------------------------------------------------------ autopilot
function AutopilotScreen() {
  const { repo, engine } = useServices();
  const q = useQuery(async () => {
    const s = await repo.settings();
    const runs = (await repo.db.getAll<AutopilotRun>('autopilotRuns')).sort((a, b) => b.ts - a.ts);
    return { s, runs };
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [hist, setHist] = useState<string | null>(null);
  if (q.error) return <div class="screen"><ErrorBox error={q.error} retry={q.reload} /></div>;
  if (!q.data) return <div class="screen"><Header title="FORGE Autopilot" back="perfil" /><Loading rows={5} /></div>;
  const { s, runs } = q.data;
  const now = new Date();
  const run = async (key?: any) => {
    setBusy(key ?? 'all');
    const r = await engine.runAutopilot('manual', key);
    setBusy(null);
    if (key) toast(r[0] ? `${r[0].status}: ${r[0].result}` : 'Nada a fazer', r[0]?.status === 'erro' ? 'err' : 'info');
  };
  return (
    <div class="screen stack">
      <Header title="FORGE Autopilot" sub="Central de automações locais" back="perfil" />
      <Card title={<h3>Modo de autonomia</h3>}>
        <Segmented value={s.autonomy} onChange={(autonomy) => act(() => repo.saveSettings({ autonomy }), 'Modo atualizado')} options={[{ value: 'manual', label: 'Manual' }, { value: 'assistida', label: 'Assistida' }, { value: 'automatica', label: 'Automática' }]} />
        <ul class="small muted" style={{ paddingLeft: '1.1rem', marginBottom: 0 }}>
          <li><b>Manual:</b> só painéis e tarefas de baixo risco; o resto você aciona.</li>
          <li><b>Assistida:</b> baixo risco roda sozinho; mudanças de plano viram propostas para aprovar.</li>
          <li><b>Automática:</b> baixo e médio risco rodam; metas e intensidade <b>sempre</b> pedem confirmação.</li>
          <li>Medicamentos nunca são alterados em nenhum modo.</li>
        </ul>
      </Card>
      <div class="notice">Execução: ao abrir o app, ao voltar para ele e a cada 15 min com ele aberto. Apps web no iPhone não rodam com o app fechado — por isso, ao abrir, tudo é colocado em dia automaticamente.</div>
      <Button block busy={busy === 'all'} icon="bolt" onClick={() => run()}>Executar tarefas pendentes agora</Button>
      {TASKS.map((t) => {
        const cfg = s.autopilot[t.key] ?? { enabled: true };
        const taskRuns = runs.filter((r) => r.task === t.key);
        const last = taskRuns[0];
        const nx = cfg.enabled && !cfg.paused ? nextRun(t, last, now) : null;
        const pol = policy(s.autonomy, t.risk);
        const state = !cfg.enabled ? 'desativada' : cfg.paused ? 'pausada' : last?.status === 'erro' ? 'erro' : last?.status === 'pendente-aprovacao' ? 'aguardando aprovação' : 'ativa';
        return (
          <Card key={t.key}>
            <div class="row between">
              <div class="grow">
                <b>{t.name}</b>
                <div class="tiny muted">Risco {t.risk} · {pol === 'executar' ? 'executa sozinha' : pol === 'propor' ? 'propõe para aprovação' : 'somente manual'}</div>
              </div>
              <span class={`badge ${state === 'ativa' ? 'lime' : state === 'erro' ? 'red' : state === 'desativada' ? '' : 'orange'}`}>{state}</span>
            </div>
            <p class="small muted" style={{ margin: '0.4rem 0' }}>{t.description}</p>
            <div class="tiny">
              <div>Última: {last ? `${formatRelative(last.ts)} — ${last.result}` : 'nunca executada'}</div>
              {last && <div class="faint">Por quê: {last.justification}</div>}
              {last?.error && <div class="red">Erro: {last.error}</div>}
              <div class="faint">Próxima: {nx ? nx.toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}</div>
            </div>
            <div class="row wrap" style={{ marginTop: '0.5rem' }}>
              <Button small busy={busy === t.key} icon="play" onClick={() => run(t.key)}>Executar</Button>
              <Button small variant="ghost" onClick={() => act(() => repo.saveSettings({ autopilot: { ...s.autopilot, [t.key]: { ...cfg, paused: !cfg.paused } } }))}>{cfg.paused ? 'Retomar' : 'Pausar'}</Button>
              <Button small variant="ghost" onClick={() => act(() => repo.saveSettings({ autopilot: { ...s.autopilot, [t.key]: { ...cfg, enabled: !cfg.enabled } } }))}>{cfg.enabled ? 'Desativar' : 'Ativar'}</Button>
              {taskRuns.length > 1 && <Button small variant="ghost" onClick={() => setHist(hist === t.key ? null : t.key)}>Histórico ({taskRuns.length})</Button>}
            </div>
            {hist === t.key && (
              <div class="list" style={{ marginTop: '0.4rem' }}>
                {taskRuns.slice(0, 15).map((r) => <Row key={r.id} title={`${new Date(r.ts).toLocaleString('pt-BR')} · ${r.status}`} meta={`${r.result}${r.error ? ` · erro: ${r.error}` : ''}`} />)}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ memória
function MemoryScreen() {
  const { repo } = useServices();
  const q = useQuery(async () => ({ s: await repo.settings(), items: (await repo.db.getAll<MemoryItem>('memory')).sort((a, b) => b.count - a.count) }));
  const [editing, setEditing] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  if (!q.data) return <div class="screen"><Header title="Memória" back="perfil" /><Loading /></div>;
  const { s, items } = q.data;
  const KIND: Record<MemoryItem['kind'], string> = { alimento: 'Alimentos frequentes', refeicao: 'Refeições', horario: 'Horários', substituicao: 'Substituições', exercicio: 'Exercícios', dificuldade: 'Dificuldades', receita: 'Receitas', fome: 'Padrões de fome' };
  const groups = new Map<string, MemoryItem[]>();
  for (const i of items) groups.set(i.kind, [...(groups.get(i.kind) ?? []), i]);
  return (
    <div class="screen stack">
      <Header title="Memória local" sub="O que o FORGE aprendeu com seu uso" back="perfil" />
      <Card>
        <ToggleRow title="Aprender com meu uso" desc="Alimentos, horários e substituições frequentes. Fica só neste aparelho." checked={s.memoryEnabled} onChange={(memoryEnabled) => act(() => repo.saveSettings({ memoryEnabled }))} />
        <Button small variant="danger" icon="trash" disabled={!items.length} onClick={() => act(async () => { if (confirm('Apagar toda a memória aprendida?')) await repo.db.clear('memory'); }, 'Memória apagada')}>Apagar tudo</Button>
      </Card>
      {!items.length && <Empty icon="🧠" title="Nada aprendido ainda" text="Conforme você registra, o FORGE passa a sugerir seus alimentos e horários habituais." />}
      {[...groups].map(([kind, list]) => (
        <Card key={kind} title={<h3>{KIND[kind as MemoryItem['kind']] ?? kind}</h3>}>
          <div class="list">
            {list.map((m) => (
              <div class="list-row" key={m.id}>
                <div class="grow">
                  {editing === m.id ? (
                    <form class="row" onSubmit={(e) => { e.preventDefault(); void act(() => repo.db.put('memory', { ...m, label })); setEditing(null); }}>
                      <input class="input grow" value={label} onInput={(e) => setLabel(e.currentTarget.value)} aria-label="Rótulo" />
                      <Button small type="submit">OK</Button>
                    </form>
                  ) : (
                    <>
                      <div class="small" style={{ fontWeight: 600, opacity: m.enabled ? 1 : 0.5 }}>{m.label}</div>
                      <div class="meta">{m.count}× · {formatRelative(m.lastSeen)}{m.enabled ? '' : ' · ignorado'}</div>
                    </>
                  )}
                </div>
                <button class="btn icon ghost" aria-label="Editar" onClick={() => { setEditing(m.id); setLabel(m.label); }}><Icon name="edit" /></button>
                <button class="btn icon ghost" aria-label={m.enabled ? 'Ignorar' : 'Usar'} onClick={() => act(() => repo.db.put('memory', { ...m, enabled: !m.enabled }))}><Icon name={m.enabled ? 'pause' : 'play'} /></button>
                <button class="btn icon ghost" aria-label="Apagar" onClick={() => act(() => repo.db.delete('memory', m.id))}><Icon name="trash" /></button>
              </div>
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}
