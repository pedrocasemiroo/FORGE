import { useState } from 'preact/hooks';
import { today, hhmmToMinutes } from '../../core/dates';
import { fmt, round } from '../../core/units';
import { useServices, act, openSheet, toast, go } from '../state';
import { Button, Field, NumberInput, Scale, Segmented } from '../components';
import { openAddFood, openWhatToEat } from './food';
import { openAssistant } from './assistant';
import { compressImage } from '../../services/device';
import type { PhotoPose } from '../../core/types';

/** Registro rápido de todos os indicadores. */
export function openQuickLog() {
  openSheet({
    id: 'quick',
    title: 'Registro rápido',
    render: (close) => {
      const tile = (emoji: string, label: string, fn: () => void) => (
        <button class="card tight pressable center" style={{ cursor: 'pointer' }} onClick={() => { close(); setTimeout(fn, 60); }}>
          <div style={{ fontSize: '1.5rem' }} aria-hidden="true">{emoji}</div>
          <div class="small" style={{ fontWeight: 650 }}>{label}</div>
        </button>
      );
      return (
        <div class="col">
          <div class="grid3">
            {tile('🍽️', 'Refeição', () => openAddFood())}
            {tile('💧', 'Água', () => openWater())}
            {tile('⚖️', 'Peso', () => openWeight())}
            {tile('😋', 'Fome', () => openHunger())}
            {tile('⚡', 'Energia/estresse', () => openMood())}
            {tile('😴', 'Sono', () => openSleep())}
            {tile('👟', 'Passos', () => openSteps())}
            {tile('📏', 'Medidas', () => openMeasurements())}
            {tile('📸', 'Foto progresso', () => openPhoto())}
            {tile('💊', 'Medicamentos', () => go('hoje/medicamentos'))}
            {tile('🏋️', 'Treino', () => go('treino'))}
            {tile('🏃', 'Corrida', () => go('treino/corrida'))}
          </div>
          <div class="grid2">
            <Button icon="spark" onClick={() => { close(); setTimeout(openWhatToEat, 60); }}>O que comer?</Button>
            <Button icon="mic" onClick={() => { close(); setTimeout(() => openAssistant(true), 60); }}>Falar com FORGE AI</Button>
          </div>
        </div>
      );
    },
  });
}

export function openWater() {
  openSheet({ id: 'water', title: 'Água', render: (close) => <WaterSheet close={close} /> });
}

function WaterSheet({ close }: { close: () => void }) {
  const { repo } = useServices();
  const [custom, setCustom] = useState<number | null>(null);
  const add = async (ml: number) => {
    const e = await act(() => repo.addWater(ml));
    if (e) {
      toast(`+${ml} ml de água`, 'ok', { label: 'Desfazer', run: () => void repo.db.delete('water', e.id) });
      close();
    }
  };
  return (
    <div class="col">
      <div class="grid3">
        {[[200, 'Copo pequeno'], [250, 'Copo'], [300, 'Copo grande'], [500, 'Garrafa'], [750, 'Garrafa grande'], [1000, '1 litro']].map(([ml, l]) => (
          <button class="card tight pressable center" onClick={() => add(ml as number)}>
            <div class="big num" style={{ color: 'var(--water)' }}>{ml}</div>
            <div class="tiny muted">ml · {l}</div>
          </button>
        ))}
      </div>
      <Field label="Outra quantidade (ml)"><NumberInput value={custom} onChange={setCustom} label="mililitros" suffix="ml" /></Field>
      <Button variant="primary" disabled={!custom || custom <= 0} onClick={() => add(custom!)}>Registrar</Button>
    </div>
  );
}

export function openWeight() {
  openSheet({ id: 'weight', title: 'Peso', render: (close) => <WeightSheet close={close} /> });
}

function WeightSheet({ close }: { close: () => void }) {
  const { repo } = useServices();
  const [kg, setKg] = useState<number | null>(null);
  const [date, setDate] = useState(today());
  return (
    <div class="col">
      <Field label="Peso (kg)" hint="Pese-se de preferência ao acordar, após ir ao banheiro, com roupas semelhantes."><NumberInput big value={kg} onChange={setKg} label="quilos" suffix="kg" /></Field>
      <Field label="Data"><input type="date" class="input" value={date} max={today()} onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></Field>
      <div class="notice">Uma pesagem isolada varia com água, sal e intestino. O FORGE usa média móvel de 7 dias para decisões.</div>
      <Button variant="primary" disabled={!kg} onClick={async () => { if (await act(() => repo.addWeight(kg!, date), `Peso registrado: ${fmt(kg, 1)} kg`)) close(); }}>Salvar</Button>
    </div>
  );
}

export function openHunger() {
  openSheet({ id: 'hunger', title: 'Fome e saciedade', render: (close) => <HungerSheet close={close} /> });
}

function HungerSheet({ close }: { close: () => void }) {
  const { repo } = useServices();
  const [hunger, setHunger] = useState<number | null>(null);
  const [satiety, setSatiety] = useState<number | null>(null);
  const [sweet, setSweet] = useState<number | null>(null);
  const [note, setNote] = useState('');
  return (
    <div class="col">
      <Field label="Fome agora (0 = nenhuma, 10 = extrema)"><Scale value={hunger} onChange={setHunger} label="fome" /></Field>
      <Field label="Saciedade após a última refeição (opcional)"><Scale value={satiety} onChange={setSatiety} label="saciedade" /></Field>
      <Field label="Vontade de doce (opcional)"><Scale value={sweet} onChange={setSweet} label="vontade de doce" /></Field>
      <Field label="Nota (opcional)"><input class="input" value={note} maxLength={140} onInput={(e) => setNote((e.target as HTMLInputElement).value)} placeholder="Ex.: depois do trabalho" /></Field>
      <Button variant="primary" disabled={hunger == null} onClick={async () => {
        if (await act(() => repo.addHunger({ date: today(), hunger: hunger!, satiety: satiety ?? undefined, sweetCraving: sweet ?? undefined, note: note || undefined }), 'Registrado')) {
          close();
          if (hunger! >= 7) setTimeout(() => toast('Fome alta: veja sugestões com mais volume e proteína.', 'info', { label: 'Ver', run: openWhatToEat }), 300);
        }
      }}>Salvar</Button>
    </div>
  );
}

export function openMood() {
  openSheet({ id: 'mood', title: 'Energia, estresse e recuperação', render: (close) => <MoodSheet close={close} /> });
}

function MoodSheet({ close }: { close: () => void }) {
  const { repo } = useServices();
  const [energy, setEnergy] = useState<number | null>(null);
  const [stress, setStress] = useState<number | null>(null);
  const [anxiety, setAnxiety] = useState<number | null>(null);
  const [soreness, setSoreness] = useState<number | null>(null);
  const [reflection, setReflection] = useState('');
  return (
    <div class="col">
      <Field label="Energia (0–10)"><Scale value={energy} onChange={setEnergy} label="energia" /></Field>
      <Field label="Estresse (0–10)"><Scale value={stress} onChange={setStress} label="estresse" /></Field>
      <Field label="Ansiedade (0–10, opcional)"><Scale value={anxiety} onChange={setAnxiety} label="ansiedade" /></Field>
      <Field label="Dor muscular pós-treino (0–10, opcional)"><Scale value={soreness} onChange={setSoreness} label="dor muscular" /></Field>
      <Field label="Reflexão (opcional)"><textarea class="input" maxLength={500} value={reflection} onInput={(e) => setReflection((e.target as HTMLTextAreaElement).value)} /></Field>
      <p class="tiny faint">Recuperação no FORGE vem do seu autorrelato e do sono registrado — não estimamos HRV, VO₂ ou “prontidão” sem dados reais.</p>
      <Button variant="primary" disabled={energy == null && stress == null && anxiety == null && soreness == null} onClick={async () => {
        if (await act(() => repo.addMood({ date: today(), energy: energy ?? undefined, stress: stress ?? undefined, anxiety: anxiety ?? undefined, soreness: soreness ?? undefined, reflection: reflection || undefined }), 'Registrado')) close();
      }}>Salvar</Button>
    </div>
  );
}

export function openSleep() {
  openSheet({ id: 'sleep', title: 'Sono', render: (close) => <SleepSheet close={close} /> });
}

function SleepSheet({ close }: { close: () => void }) {
  const { repo } = useServices();
  const [bed, setBed] = useState('21:30');
  const [wake, setWake] = useState('07:20');
  const [quality, setQuality] = useState<'1' | '2' | '3' | '4' | '5'>('4');
  const mins = (hhmmToMinutes(wake) - hhmmToMinutes(bed) + 1440) % 1440;
  const hours = round(mins / 60, 2);
  return (
    <div class="col">
      <div class="grid2">
        <Field label="Deitou"><input type="time" class="input" value={bed} onInput={(e) => setBed((e.target as HTMLInputElement).value)} /></Field>
        <Field label="Acordou"><input type="time" class="input" value={wake} onInput={(e) => setWake((e.target as HTMLInputElement).value)} /></Field>
      </div>
      <div class="center big num">{fmt(hours, 1)} h</div>
      <Field label="Qualidade percebida">
        <Segmented value={quality} onChange={setQuality} options={[{ value: '1', label: 'Ruim' }, { value: '2', label: '2' }, { value: '3', label: 'Ok' }, { value: '4', label: '4' }, { value: '5', label: 'Ótima' }]} />
      </Field>
      <Button variant="primary" disabled={hours <= 0 || hours > 16} onClick={async () => {
        if (await act(() => repo.addSleep({ date: today(), bedtime: bed, wake, hours, quality: Number(quality), source: 'manual' }), 'Sono registrado')) close();
      }}>Salvar</Button>
    </div>
  );
}

export function openSteps() {
  openSheet({ id: 'steps', title: 'Passos e atividade', render: (close) => <StepsSheet close={close} /> });
}

function StepsSheet({ close }: { close: () => void }) {
  const { repo } = useServices();
  const [steps, setSteps] = useState<number | null>(null);
  return (
    <div class="col">
      <Field label="Passos de hoje" hint="Veja no app Saúde do iPhone ou importe automaticamente via Atalho (Perfil › Apple Saúde)."><NumberInput big value={steps} onChange={setSteps} label="passos" /></Field>
      <Button variant="primary" disabled={!steps || steps < 0} onClick={async () => { if (await act(() => repo.setActivity(today(), { steps: Math.round(steps!) }), 'Passos registrados')) close(); }}>Salvar</Button>
    </div>
  );
}

export function openMeasurements() {
  openSheet({ id: 'measure', title: 'Medidas corporais', render: (close) => <MeasureSheet close={close} /> });
}

function MeasureSheet({ close }: { close: () => void }) {
  const { repo } = useServices();
  const [m, setM] = useState<{ waistCm: number | null; chestCm: number | null; armCm: number | null; thighCm: number | null; hipCm: number | null; bodyFatPct: number | null }>({ waistCm: null, chestCm: null, armCm: null, thighCm: null, hipCm: null, bodyFatPct: null });
  const [method, setMethod] = useState('');
  const f = (k: keyof typeof m, label: string, hint?: string) => <Field label={label} hint={hint}><NumberInput value={m[k]} onChange={(v) => setM({ ...m, [k]: v })} label={label} suffix={k === 'bodyFatPct' ? '%' : 'cm'} /></Field>;
  return (
    <div class="col">
      <div class="grid2">
        {f('waistCm', 'Cintura', 'na altura do umbigo, relaxado')}
        {f('chestCm', 'Peito')}
        {f('armCm', 'Braço', 'contraído, maior circunferência')}
        {f('thighCm', 'Coxa')}
        {f('hipCm', 'Quadril')}
        {f('bodyFatPct', 'Gordura % (se medida)')}
      </div>
      {m.bodyFatPct != null && <Field label="Método da medição de gordura"><input class="input" value={method} onInput={(e) => setMethod((e.target as HTMLInputElement).value)} placeholder="Ex.: bioimpedância da academia, dobras com profissional" /></Field>}
      <p class="tiny faint">O FORGE não estima percentual de gordura por foto ou fórmula: só registra quando você mediu.</p>
      <Button variant="primary" disabled={Object.values(m).every((v) => v == null)} onClick={async () => {
        const clean = Object.fromEntries(Object.entries(m).filter(([, v]) => v != null));
        if (await act(() => repo.addMeasurement({ date: today(), ...clean, bodyFatMethod: m.bodyFatPct != null ? method || 'não informado' : undefined }), 'Medidas salvas')) close();
      }}>Salvar</Button>
    </div>
  );
}

export function openPhoto() {
  openSheet({ id: 'photo', title: 'Foto de progresso', render: (close) => <PhotoSheet close={close} /> });
}

function PhotoSheet({ close }: { close: () => void }) {
  const { repo } = useServices();
  const [pose, setPose] = useState<PhotoPose>('frente');
  const [busy, setBusy] = useState(false);
  return (
    <div class="col">
      <Segmented value={pose} onChange={setPose} options={[{ value: 'frente', label: 'Frente' }, { value: 'lado', label: 'Lado' }, { value: 'costas', label: 'Costas' }]} />
      <div class="notice">Mesma luz, distância e horário ajudam a comparar. As fotos ficam só neste aparelho (sem localização/EXIF) e podem ser protegidas com Face ID/PIN.</div>
      <label class={`btn primary ${busy ? 'disabled' : ''}`}>
        📸 Tirar/escolher foto
        <input type="file" accept="image/*" capture="user" class="sr-only" onChange={async (e) => {
          const f = (e.target as HTMLInputElement).files?.[0];
          if (!f) return;
          setBusy(true);
          const blob = await compressImage(f, 1600, 0.85).catch(() => null);
          setBusy(false);
          if (!blob) return toast('Não foi possível processar a imagem.', 'err');
          if (await act(() => repo.addPhoto(today(), pose, blob), 'Foto salva')) close();
        }} />
      </label>
    </div>
  );
}

