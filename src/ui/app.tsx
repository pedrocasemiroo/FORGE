import { useEffect, useRef, useState } from 'preact/hooks';
import { Services, setSheetSink, setToastSink, toast, useRoute, useServices, useQuery, act, go, type AppServices, type SheetSpec, type Toast } from './state';
import { Button, Field, Icon, NumberInput } from './components';
import { TodayScreen } from './screens/today';
import { NutritionScreen } from './screens/nutrition';
import { TrainingScreen } from './screens/training';
import { ProgressScreen } from './screens/progress';
import { ProfileScreen } from './screens/profile';
import { openQuickLog, openWater } from './sheets/quick';
import { openAssistant } from './sheets/assistant';
import { openAddFood } from './sheets/food';
import { Database } from '../data/db';
import { Repo } from '../data/repo';
import { Engine } from '../data/engine';
import { log, errorMessage, setLogSink } from '../data/log';
import { verifyBiometric, verifyPin } from '../data/security';
import { decodePayloadParam } from '../core/health';
import { queueShortcutPayload, processHealthInbox } from '../services/healthSync';
import { fetchWeather, getPosition } from '../services/online';
import { isIOS, isStandalone, scheduleReminders, haptic } from '../services/device';
import type { TacoFile } from '../core/foods';
import type { AppSettings, LogEntry } from '../core/types';

const TABS = [
  { key: 'hoje', label: 'Hoje', icon: 'hoje' },
  { key: 'nutricao', label: 'Nutrição', icon: 'nutricao' },
  { key: 'treino', label: 'Treino', icon: 'treino' },
  { key: 'evolucao', label: 'Evolução', icon: 'evolucao' },
  { key: 'perfil', label: 'Perfil', icon: 'perfil' },
] as const;

async function loadTaco(): Promise<TacoFile | null> {
  try {
    const r = await fetch('./data/taco.json', { cache: 'force-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()) as TacoFile;
  } catch (e) {
    log('error', 'taco.load', errorMessage(e));
    return null;
  }
}

/** Inicialização: banco (com migração e instantâneo pré-migração), base TACO, seed e motor. */
async function boot(): Promise<AppServices> {
  const db = new Database();
  await db.open();
  const logBuf: LogEntry[] = [];
  let flushT: ReturnType<typeof setTimeout> | null = null;
  setLogSink((e) => {
    logBuf.push(e);
    if (!flushT) flushT = setTimeout(() => { flushT = null; void db.putMany('logs', logBuf.splice(0), { silent: true }).catch(() => {}); }, 1500);
  });
  if (db.migratedFrom) log('info', 'db.migrated', `v${db.migratedFrom}`);
  const repo = new Repo(db);
  await repo.init(await loadTaco());
  const engine = new Engine(repo);
  engine.start();
  // poda de logs antigos (mantém 500)
  void db.getAll<LogEntry>('logs').then((all) => {
    if (all.length > 500) void db.deleteMany('logs', all.sort((a, b) => a.ts - b.ts).slice(0, all.length - 500).map((l) => l.id));
  });
  // pede ao navegador para não apagar os dados automaticamente (quando suportado)
  void navigator.storage?.persisted?.().then((p) => (p ? true : navigator.storage.persist?.())).catch(() => {});
  return { repo, engine, version: __APP_VERSION__ };
}

export function App() {
  const [services, setServices] = useState<AppServices | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  useEffect(() => {
    boot().then(setServices).catch((e) => {
      log('error', 'boot.failed', errorMessage(e));
      setFatal(errorMessage(e));
    });
  }, []);
  if (fatal) return (
    <div class="lock" role="alert">
      <div class="brand">FORGE</div>
      <h2>Não foi possível abrir os dados</h2>
      <p class="small muted center">{fatal}</p>
      <p class="tiny faint center">Seus dados não foram alterados. Se estiver em navegação privada, abra no Safari normal ou no app instalado.</p>
      <Button onClick={() => location.reload()}>Tentar novamente</Button>
    </div>
  );
  if (!services) return <Splash />;
  return (
    <Services.Provider value={services}>
      <Shell />
    </Services.Provider>
  );
}

function Splash() {
  return (
    <div class="lock" aria-busy="true">
      <div class="brand" style={{ fontSize: '1.1rem' }}>FORGE</div>
      <span class="spinner" />
      <span class="tiny faint">Personal Performance</span>
    </div>
  );
}

function Shell() {
  const { repo, engine } = useServices();
  const route = useRoute();
  const settingsQ = useQuery(() => repo.settings());
  const [sheet, setSheet] = useState<SheetSpec | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [locked, setLocked] = useState<boolean | null>(null);
  const hiddenAt = useRef<number | null>(null);
  const settings = settingsQ.data;

  // toasts e sheets
  useEffect(() => {
    let n = 0;
    setToastSink((t) => {
      const id = ++n;
      setToasts((list) => [...list.slice(-2), { ...t, id }]);
      setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), t.action ? 6000 : 3200);
    });
    setSheetSink(setSheet);
  }, []);

  // tema
  useEffect(() => {
    if (!settings) return;
    const apply = () => {
      const dark = settings.theme === 'escuro' || (settings.theme === 'sistema' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'escuro' : 'claro';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0a0a0b' : '#f5f5f2');
    };
    apply();
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings?.theme]);

  // bloqueio inicial
  useEffect(() => {
    if (settings && locked === null) setLocked(!!(settings.security.lockEnabled && settings.security.pinHash));
  }, [settings]);

  // Autopilot: ao abrir, ao voltar ao app e a cada 15 min aberto
  useEffect(() => {
    let alive = true;
    const run = async (trigger: 'abertura' | 'intervalo') => {
      if (!alive) return;
      await handleIncoming(repo);
      const s = await repo.settings();
      if (s.online.weather && (!repo.weather || Date.now() - repo.weather.fetchedAt > 3_600_000)) {
        try {
          const p = await getPosition(8000);
          repo.weather = await fetchWeather(p.coords.latitude, p.coords.longitude);
        } catch (e) {
          log('warn', 'weather.failed', errorMessage(e));
        }
      }
      await engine.runAutopilot(trigger);
      await scheduleToday();
    };
    const scheduleToday = async () => {
      const s = await repo.settings();
      const list = await engine.reminders();
      scheduleReminders(list, (r) => toast(`🔔 ${r.title} — ${r.body}`, 'info'), s.notifications.enabled);
    };
    void run('abertura');
    const t = setInterval(() => void run('intervalo'), 15 * 60_000);
    const onVis = () => {
      if (document.visibilityState === 'hidden') hiddenAt.current = Date.now();
      else {
        void repo.settings().then((s) => {
          const lockAfter = s.security.autoLockMinutes * 60_000;
          if (s.security.lockEnabled && s.security.pinHash && hiddenAt.current && Date.now() - hiddenAt.current > lockAfter) setLocked(true);
        });
        void run('intervalo');
      }
    };
    document.addEventListener('visibilitychange', onVis);
    const onHash = () => void handleIncoming(repo);
    addEventListener('hashchange', onHash);
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', onVis); removeEventListener('hashchange', onHash); };
  }, []);

  if (!settings || locked === null) return <Splash />;
  if (locked) return <LockScreen settings={settings} onUnlock={() => setLocked(false)} />;
  if (!settings.onboarded) return <Onboarding />;

  const Screen = { hoje: TodayScreen, nutricao: NutritionScreen, treino: TrainingScreen, evolucao: ProgressScreen, perfil: ProfileScreen }[route.tab];
  return (
    <div class="app">
      <a href="#main" class="sr-only">Pular para o conteúdo</a>
      <main id="main"><Screen route={route} /></main>
      {!route.sub.includes('ao-vivo') && !route.sub.startsWith('sessao/') && (
        <>
          <button class="fab ai no-print" aria-label="FORGE AI — assistente" onClick={() => openAssistant(false)}><Icon name="spark" /></button>
          <button class="fab no-print" aria-label="Registro rápido" onClick={() => { haptic(12); openQuickLog(); }}><Icon name="plus" /></button>
        </>
      )}
      <div class="tabbar no-print">
        <nav aria-label="Navegação principal">
          {TABS.map((t) => (
            <a key={t.key} href={`#/${t.key}`} class={route.tab === t.key ? 'on' : ''} aria-current={route.tab === t.key ? 'page' : undefined}>
              <Icon name={t.icon} />
              <span>{t.label}</span>
            </a>
          ))}
        </nav>
      </div>
      {sheet && <SheetHost spec={sheet} onClose={() => setSheet(null)} />}
      <div class="toasts" aria-live="polite" role="status">
        {toasts.map((t) => (
          <div key={t.id} class={`toast ${t.kind}`}>
            <span>{t.text}</span>
            {t.action && <button class="btn small ghost" onClick={() => { t.action!.run(); setToasts((l) => l.filter((x) => x.id !== t.id)); }}>{t.action.label}</button>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Trata deep links: #/importar?d=… (Atalho do iOS) e ações rápidas (#/hoje?agua=250, ?registrar=…, ?voz=1). */
async function handleIncoming(repo: Repo) {
  const hash = location.hash;
  if (hash.startsWith('#/importar')) {
    const params = new URLSearchParams(hash.split('?')[1] ?? '');
    const d = params.get('d');
    history.replaceState(null, '', `${location.pathname}#/hoje`);
    dispatchEvent(new HashChangeEvent('hashchange'));
    if (!d) return;
    try {
      const r = await queueShortcutPayload(repo, decodePayloadParam(d));
      if (!r.ok) { toast(`Importação recusada: ${r.error}`, 'err'); return; }
      const p = await processHealthInbox(repo);
      await repo.saveSettings({ lastHealthSync: Date.now() });
      toast(`Apple Saúde: ${p.message}`);
    } catch (e) {
      toast(`Importação recusada: ${errorMessage(e)}`, 'err');
    }
    return;
  }
  const q = new URLSearchParams(hash.split('?')[1] ?? '');
  const agua = Number(q.get('agua'));
  const clean = () => history.replaceState(null, '', `${location.pathname}${hash.split('?')[0]}`);
  if (agua > 0 && agua <= 2000) {
    clean();
    await act(() => repo.addWater(agua), `+${agua} ml de água`);
  } else if (q.get('acao') === 'agua') { clean(); openWater(); }
  else if (q.get('acao') === 'refeicao') { clean(); openAddFood(); }
  else if (q.get('acao') === 'voz') { clean(); openAssistant(true); }
  else if (q.get('acao') === 'registro') { clean(); openQuickLog(); }
}

function SheetHost({ spec, onClose }: { spec: SheetSpec; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus?.(); };
  }, [spec.id]);
  return (
    <>
      <div class="backdrop" onClick={onClose} aria-hidden="true" />
      <div class="sheet" role="dialog" aria-modal="true" aria-label={spec.title} tabIndex={-1} ref={ref} style={spec.full ? { height: '92dvh' } : undefined}>
        <div class="sheet-grip" aria-hidden="true" />
        <div class="sheet-head">
          <h2>{spec.title}</h2>
          <button class="btn icon ghost" aria-label="Fechar" onClick={onClose}><Icon name="close" /></button>
        </div>
        <div class="sheet-body">{spec.render(onClose)}</div>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ bloqueio
function LockScreen({ settings, onUnlock }: { settings: AppSettings; onUnlock: () => void }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  const [wait, setWait] = useState(0);
  const sec = settings.security;
  const bio = async () => {
    if (sec.webauthnCredentialId && (await verifyBiometric(sec.webauthnCredentialId))) onUnlock();
  };
  useEffect(() => { if (sec.webauthnCredentialId) void bio(); }, []);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  const press = async (d: string) => {
    if (wait > 0) return;
    const next = (pin + d).slice(0, 8);
    setPin(next);
    setError('');
    if (next.length >= 4 && sec.pinHash && sec.pinSalt && (await verifyPin(next, sec.pinHash, sec.pinSalt))) { haptic(15); onUnlock(); return; }
    if (next.length === 8) {
      const t = tries + 1;
      setTries(t);
      setPin('');
      setError('PIN incorreto');
      haptic([60, 40, 60]);
      if (t >= 5) setWait(Math.min(300, 30 * (t - 4)));
    }
  };
  return (
    <div class="lock">
      <div class="brand" style={{ fontSize: '1rem' }}>FORGE</div>
      <Icon name="lock" size="2rem" />
      <div class="pin-dots" aria-label={`${pin.length} dígitos digitados`}>{Array.from({ length: Math.max(4, pin.length) }, (_, i) => <i key={i} class={i < pin.length ? 'on' : ''} />)}</div>
      <div class="small red" role="alert" style={{ minHeight: '1.2em' }}>{wait > 0 ? `Muitas tentativas. Aguarde ${wait}s.` : error}</div>
      <div class="pinpad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} onClick={() => press(d)} aria-label={d}>{d}</button>)}
        <button onClick={bio} aria-label="Face ID" disabled={!sec.webauthnCredentialId} style={{ fontSize: '1rem' }}>{sec.webauthnCredentialId ? '🙂' : ''}</button>
        <button onClick={() => press('0')} aria-label="0">0</button>
        <button onClick={() => { setPin(pin.slice(0, -1)); }} aria-label="Apagar" style={{ fontSize: '1rem' }}>⌫</button>
      </div>
      {pin.length >= 4 && <Button small variant="ghost" onClick={() => { setTries(tries + 1); setPin(''); setError('PIN incorreto'); if (tries + 1 >= 5) setWait(30 * (tries - 3)); }}>Confirmar</Button>}
      <p class="tiny faint center" style={{ maxWidth: '18rem' }}>Esqueceu o PIN? Os dados estão neste aparelho; sem o PIN só é possível restaurar um backup após apagar os dados do site nos Ajustes do Safari.</p>
    </div>
  );
}

// ------------------------------------------------------------------ onboarding
function Onboarding() {
  const { repo } = useServices();
  const q = useQuery(async () => ({ p: await repo.profile(), s: await repo.settings() }));
  const [step, setStep] = useState(0);
  const [w, setW] = useState<number | null>(null);
  if (!q.data) return <Splash />;
  const { p, s } = q.data;
  const finish = async () => {
    await act(async () => {
      if (w && w !== p.weightKg) await repo.addWeight(w);
      await repo.saveSettings({ onboarded: true });
    });
    go('hoje');
  };
  const steps = [
    <>
      <div class="brand" style={{ fontSize: '1rem' }}>FORGE</div>
      <h1 style={{ margin: '0.5rem 0' }}>Olá, {p.name}.</h1>
      <p class="muted">Seu app de performance pessoal: nutrição, musculação, corrida e evolução — tudo no seu iPhone, offline e sem custo.</p>
      <div class="card tight small">
        <b>Seu plano de {p.cycleDays} dias</b>
        <ul style={{ paddingLeft: '1.1rem', margin: '0.4rem 0 0' }}>
          <li>Recomposição corporal: {p.weightKg} kg → {p.targetWeightKg} kg (estimativa, sem promessa)</li>
          <li>Musculação 5×/semana às {s.routine.workout}, iniciante, técnica primeiro</li>
          <li>Caminhada/corrida progressiva de 8 semanas</li>
          <li>Água subindo aos poucos a partir de {s.hydration.startMl} ml</li>
        </ul>
      </div>
    </>,
    <>
      <h2>Privacidade</h2>
      <ul class="small" style={{ paddingLeft: '1.1rem' }}>
        <li>Seus dados ficam <b>somente neste aparelho</b>. Sem conta, sem servidor, sem anúncios, sem telemetria.</li>
        <li>Conexões externas (código de barras, clima) são <b>desligadas</b> por padrão e você decide.</li>
        <li>Faça backup periódico em Perfil → Dados (pode ter senha).</li>
        <li>Medicamentos: apenas lembretes dos horários; o FORGE <b>nunca</b> sugere ou altera doses.</li>
      </ul>
      <p class="tiny faint">O FORGE não substitui profissionais de saúde. Dor no peito, desmaio, palpitações ou falta de ar anormal: pare e procure atendimento.</p>
    </>,
    <>
      <h2>Peso de hoje</h2>
      <p class="small muted">Opcional. Pese-se em jejum, após o banheiro. As decisões usam médias semanais, nunca uma pesagem isolada.</p>
      <Field label="Peso (kg)"><NumberInput value={w} onChange={setW} step={0.1} big placeholder={String(p.weightKg)} label="peso de hoje" suffix="kg" /></Field>
      {isIOS() && !isStandalone() && (
        <div class="notice"><b>Instale na Tela de Início:</b> no Safari toque em Compartilhar <span aria-hidden="true">⬆︎</span> → "Adicionar à Tela de Início". Assim o FORGE abre em tela cheia, funciona offline e pode enviar notificações.</div>
      )}
    </>,
  ];
  return (
    <div class="screen stack" style={{ paddingBottom: '2rem' }}>
      {steps[step]}
      <div class="row between">
        <span class="tiny faint">{step + 1}/{steps.length}</span>
        <div class="row">
          {step > 0 && <Button variant="ghost" onClick={() => setStep(step - 1)}>Voltar</Button>}
          {step < steps.length - 1 ? <Button variant="primary" onClick={() => setStep(step + 1)}>Continuar</Button> : <Button variant="primary" onClick={finish}>Começar</Button>}
        </div>
      </div>
      <a class="small center" href="#/perfil/dados-pessoais" onClick={() => void repo.saveSettings({ onboarded: true })}>Ajustar meus dados primeiro</a>
    </div>
  );
}

