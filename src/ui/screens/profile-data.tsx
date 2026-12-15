import { useState } from 'preact/hooks';
import { useServices, useQuery, act, go, toast } from '../state';
import { Button, Card, Empty, ErrorBox, Field, Header, Loading, NumberInput, Row, SectionTitle, ToggleRow } from '../components';
import { formatRelative, today } from '../../core/dates';
import { fmt } from '../../core/units';
import { toCSV } from '../../core/reports';
import { STORE_NAMES, deleteAllSnapshots, listSnapshots, loadSnapshot, saveSnapshot, type StoreName } from '../../data/db';
import { hashPin, platformAuthenticatorAvailable, registerBiometric } from '../../data/security';
import { download, isIOS, isStandalone, shareOrDownload } from '../../services/device';
import { importHealthExport, processHealthInbox, queueShortcutPayload } from '../../services/healthSync';
import { getPosition, fetchWeather } from '../../services/online';
import { decodePayloadParam } from '../../core/health';
import type { Food, LogEntry } from '../../core/types';

// ------------------------------------------------------------------ dados e backup
const STORE_LABEL: Partial<Record<StoreName, string>> = {
  mealEntries: 'Refeições (itens)', water: 'Água', weights: 'Peso', measurements: 'Medidas', sleep: 'Sono', hunger: 'Fome', mood: 'Energia/estresse',
  activity: 'Atividade (passos)', workoutSessions: 'Sessões de treino', exerciseSets: 'Séries', runningSessions: 'Corridas', medicationLogs: 'Registros de medicamentos',
  supplementLogs: 'Registros de suplementos', dailySummaries: 'Resumos diários', pantry: 'Despensa', foods: 'Alimentos cadastrados', nutritionGoals: 'Metas',
};

export function DataScreen() {
  const { repo, version } = useServices();
  const snaps = useQuery(() => listSnapshots());
  const [pwd, setPwd] = useState('');
  const [pwd2, setPwd2] = useState('');
  const [importPwd, setImportPwd] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [store, setStore] = useState<StoreName>('mealEntries');

  const exportBackup = async () => {
    if (pwd && pwd !== pwd2) { toast('As senhas não conferem.', 'err'); return; }
    if (pwd && pwd.length < 8) { toast('Use uma senha com pelo menos 8 caracteres.', 'err'); return; }
    setBusy('export');
    await act(async () => {
      const { blob, filename } = await repo.exportBackup(version, pwd || undefined);
      await shareOrDownload(blob, filename, 'Backup FORGE');
      await repo.saveSettings({ lastBackupAt: Date.now() });
    }, pwd ? 'Backup criptografado gerado' : 'Backup gerado');
    setBusy(null);
  };

  const importBackup = async (file: File) => {
    if (!confirm('Restaurar substitui TODOS os dados atuais pelos do backup. Um instantâneo local dos dados atuais será criado antes. Continuar?')) return;
    setBusy('import');
    await act(async () => {
      const r = await repo.importBackup(await file.text(), importPwd || undefined);
      toast(`Backup restaurado: ${r.records} registros.`);
      setTimeout(() => location.reload(), 800);
    });
    setBusy(null);
  };

  return (
    <div class="screen stack">
      <Header title="Dados e backup" back="perfil" />
      <div class="notice">Seus dados ficam apenas neste aparelho (IndexedDB). Não há conta, servidor ou nuvem do FORGE. Exporte um backup regularmente e guarde-o no app Arquivos/iCloud Drive — se o Safari apagar os dados do site ou o iPhone for trocado, o backup é a única cópia.</div>
      <Card title={<h3>Exportar backup completo</h3>}>
        <div class="col">
          <Field label="Senha (opcional, recomendado)" hint="AES-256-GCM. Sem a senha não há como recuperar."><input class="input" type="password" autocomplete="new-password" value={pwd} onInput={(e) => setPwd(e.currentTarget.value)} /></Field>
          {pwd && <Field label="Confirmar senha"><input class="input" type="password" autocomplete="new-password" value={pwd2} onInput={(e) => setPwd2(e.currentTarget.value)} /></Field>}
          <Button variant="primary" icon="download" busy={busy === 'export'} onClick={exportBackup}>Gerar backup {pwd ? 'criptografado' : '(sem senha)'}</Button>
          <p class="tiny faint">Inclui fotos de progresso. Sem senha, o arquivo é legível por quem tiver acesso a ele.</p>
        </div>
      </Card>
      <Card title={<h3>Restaurar backup</h3>}>
        <div class="col">
          <Field label="Senha do backup (se criptografado)"><input class="input" type="password" value={importPwd} onInput={(e) => setImportPwd(e.currentTarget.value)} /></Field>
          <label class="btn block" style={{ cursor: 'pointer' }}>
            {busy === 'import' ? 'Restaurando…' : 'Escolher arquivo .json'}
            <input type="file" accept=".json,application/json" class="sr-only" onChange={(e) => { const f = e.currentTarget.files?.[0]; if (f) void importBackup(f); e.currentTarget.value = ''; }} />
          </label>
          <p class="tiny faint">O arquivo é validado (formato, versão e checksum SHA-256) antes de qualquer alteração.</p>
        </div>
      </Card>
      <Card title={<h3>Exportar planilha (CSV)</h3>}>
        <div class="row">
          <select class="input grow" value={store} onChange={(e) => setStore(e.currentTarget.value as StoreName)} aria-label="Tipo de dado">
            {Object.entries(STORE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <Button icon="download" onClick={() => act(async () => {
            const rows = await repo.exportStoreRows(store);
            if (!rows.length) { toast('Sem registros.', 'info'); return; }
            download(new Blob(['﻿' + toCSV(rows)], { type: 'text/csv;charset=utf-8' }), `forge-${store}-${today()}.csv`);
          })}>CSV</Button>
        </div>
        <p class="tiny faint">Relatórios em PDF: Evolução → Relatórios.</p>
      </Card>
      <Card title={<h3>Instantâneos locais</h3>}>
        <p class="small muted" style={{ marginTop: 0 }}>Criados automaticamente (diário e antes de migrações/restaurações). Ficam neste aparelho.</p>
        {snaps.data?.length ? (
          <div class="list">
            {snaps.data.map((s) => (
              <Row key={s.id} title={s.label} meta={`${new Date(s.ts).toLocaleString('pt-BR')} · esquema v${s.schema}`}
                right={<Button small variant="ghost" onClick={() => act(async () => {
                  if (!confirm('Restaurar este instantâneo? Os dados atuais serão substituídos (um novo instantâneo deles será criado antes).')) return;
                  const snap = await loadSnapshot(s.id);
                  if (!snap) throw new Error('Instantâneo não encontrado.');
                  await saveSnapshot('pre-restauracao', await repo.db.dump(), 5);
                  await repo.db.restore(snap.data);
                  toast('Instantâneo restaurado');
                  setTimeout(() => location.reload(), 600);
                })}>Restaurar</Button>} />
            ))}
          </div>
        ) : <p class="small faint">Nenhum ainda.</p>}
        <Button small icon="plus" onClick={() => act(async () => { await saveSnapshot('manual', await repo.db.dump(), 3); snaps.reload(); }, 'Instantâneo criado')}>Criar agora</Button>
      </Card>
      <Card title={<h3>Verificação de integridade</h3>}>
        <div class="row">
          <Button small onClick={() => act(async () => { const r = await repo.integrityCheck(false); toast(r.length ? `${r.length} problema(s): ${r.slice(0, 2).join('; ')}` : 'Nenhum problema encontrado', r.length ? 'info' : 'ok'); })}>Verificar</Button>
          <Button small variant="ghost" onClick={() => act(async () => { const r = await repo.integrityCheck(true); toast(r.length ? `${r.length} item(ns) corrigido(s)` : 'Nada a corrigir'); })}>Verificar e corrigir</Button>
        </div>
      </Card>
      <Card class="danger" title={<h3>Apagar todos os dados</h3>}>
        <p class="small muted" style={{ marginTop: 0 }}>Remove definitivamente registros, fotos, metas, memória e instantâneos deste aparelho.</p>
        <Button variant="danger" icon="trash" onClick={() => act(async () => {
          if (!confirm('Apagar TODOS os dados do FORGE deste aparelho? Esta ação não pode ser desfeita.')) return;
          const typed = prompt('Digite APAGAR para confirmar');
          if (typed?.trim().toUpperCase() !== 'APAGAR') { toast('Cancelado.', 'info'); return; }
          await repo.wipeAll();
          await deleteAllSnapshots();
          localStorage.clear();
          location.hash = '#/hoje';
          location.reload();
        })}>Apagar tudo</Button>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ segurança e privacidade
export function SecurityScreen() {
  const { repo } = useServices();
  const q = useQuery(async () => ({ s: await repo.settings(), bio: await platformAuthenticatorAvailable() }));
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  if (q.error) return <div class="screen"><ErrorBox error={q.error} /></div>;
  if (!q.data) return <div class="screen"><Header title="Segurança" back="perfil" /><Loading /></div>;
  const { s, bio } = q.data;
  const sec = s.security;
  return (
    <div class="screen stack">
      <Header title="Privacidade e segurança" back="perfil" />
      <Card title={<h3>Bloqueio do app</h3>}>
        <div class="col">
          {!sec.pinHash ? (
            <>
              <p class="small muted" style={{ margin: 0 }}>Crie um PIN de 4–8 dígitos. Ele é armazenado apenas como hash (PBKDF2).</p>
              <div class="grid2">
                <Field label="PIN"><input class="input" type="password" inputMode="numeric" autocomplete="new-password" maxLength={8} value={pin} onInput={(e) => setPin(e.currentTarget.value.replace(/\D/g, ''))} /></Field>
                <Field label="Repita"><input class="input" type="password" inputMode="numeric" autocomplete="new-password" maxLength={8} value={pin2} onInput={(e) => setPin2(e.currentTarget.value.replace(/\D/g, ''))} /></Field>
              </div>
              <Button variant="primary" disabled={pin.length < 4 || pin !== pin2} onClick={() => act(async () => {
                const { hash, salt } = await hashPin(pin);
                await repo.saveSettings({ security: { ...sec, pinHash: hash, pinSalt: salt, lockEnabled: true } });
                setPin(''); setPin2('');
              }, 'Bloqueio ativado')}>Ativar bloqueio com PIN</Button>
            </>
          ) : (
            <>
              <ToggleRow title="Bloquear ao abrir" checked={sec.lockEnabled} onChange={(lockEnabled) => act(() => repo.saveSettings({ security: { ...sec, lockEnabled } }))} />
              <Field label="Bloquear após inatividade (min)"><NumberInput value={sec.autoLockMinutes} onChange={(v) => act(() => repo.saveSettings({ security: { ...sec, autoLockMinutes: Math.max(1, Math.min(60, v ?? 5)) } }))} label="minutos" /></Field>
              {bio ? (
                sec.webauthnCredentialId ? (
                  <Row title="Face ID / Touch ID" meta="Cadastrado como chave de acesso local" right={<Button small variant="ghost" onClick={() => act(() => repo.saveSettings({ security: { ...sec, webauthnCredentialId: undefined } }), 'Removido')}>Remover</Button>} />
                ) : (
                  <Button icon="lock" onClick={() => act(async () => { const id = await registerBiometric(); await repo.saveSettings({ security: { ...sec, webauthnCredentialId: id } }); }, 'Face ID / Touch ID cadastrado')}>Usar Face ID / Touch ID</Button>
                )
              ) : <p class="tiny faint">Face ID/Touch ID via chave de acesso não está disponível neste navegador/contexto (requer HTTPS e Safari 16+).</p>}
              <Button variant="danger" onClick={() => act(async () => { if (confirm('Remover o PIN e desativar o bloqueio?')) await repo.saveSettings({ security: { lockEnabled: false, autoLockMinutes: sec.autoLockMinutes } }); }, 'Bloqueio removido')}>Remover PIN</Button>
            </>
          )}
          <p class="tiny faint">O bloqueio protege a interface do app. A proteção dos dados armazenados é feita pela criptografia do próprio iPhone (código do aparelho). Use backup com senha para arquivos exportados.</p>
        </div>
      </Card>
      <Card title={<h3>Conexões externas (opcionais)</h3>}>
        <ToggleRow title="Open Food Facts" desc="Busca por código de barras/nome. Envia apenas o código ou o termo pesquisado; nenhum dado pessoal." checked={s.online.openFoodFacts} onChange={(v) => act(() => repo.saveSettings({ online: { ...s.online, openFoodFacts: v } }))} />
        <ToggleRow title="Clima no briefing (Open-Meteo)" desc="Envia sua localização aproximada (2 casas decimais ≈ 1 km) para obter o clima. Sem cadastro, sem chave." checked={s.online.weather} onChange={(v) => act(async () => {
          if (v) {
            const pos = await getPosition();
            repo.weather = await fetchWeather(pos.coords.latitude, pos.coords.longitude);
          } else repo.weather = null;
          await repo.saveSettings({ online: { ...s.online, weather: v } });
        })} />
        <p class="tiny faint">Nenhum dado de saúde é enviado para fora do aparelho. O FORGE não usa publicidade, rastreadores ou telemetria.</p>
      </Card>
      <Button block variant="ghost" onClick={() => go('perfil/dados')}>Backup, exportação e exclusão de dados →</Button>
    </div>
  );
}

// ------------------------------------------------------------------ Apple Saúde
const SAMPLE = { v: 1, steps: { '2026-01-10': 8432 }, sleep: { '2026-01-10': 7.2 }, weight: [{ date: '2026-01-10', kg: 79.6 }], activeKcal: { '2026-01-10': 420 } };

export function HealthScreen() {
  const { repo } = useServices();
  const q = useQuery(() => repo.settings());
  const [pct, setPct] = useState<number | null>(null);
  const [paste, setPaste] = useState('');
  const run = async (file: File) => {
    setPct(0);
    await act(async () => {
      const r = await importHealthExport(repo, file, { sinceDays: 120, onProgress: setPct });
      await repo.saveSettings({ lastHealthSync: Date.now() });
      toast(`${r.records} registros lidos · ${r.imported} dia(s) atualizados`);
    });
    setPct(null);
  };
  return (
    <div class="screen stack">
      <Header title="Apple Saúde" sub={q.data?.lastHealthSync ? `Última sincronização ${formatRelative(q.data.lastHealthSync)}` : 'Sem sincronização ainda'} back="perfil" />
      <div class="notice">Apps web não acessam o HealthKit diretamente (limitação da Apple). O FORGE oferece dois caminhos gratuitos e locais, com deduplicação automática. Para leitura/escrita direta no HealthKit é necessário o app nativo (veja INSTALLATION.md).</div>
      <Card title={<h3>1. Atalho do iOS (recomendado, diário)</h3>}>
        <ol class="small" style={{ paddingLeft: '1.1rem', margin: 0 }}>
          <li>No app <b>Atalhos</b>, crie um atalho com ações "Buscar Amostras de Saúde" para Passos, Sono, Peso e Energia Ativa (hoje/ontem).</li>
          <li>Monte um <b>Dicionário</b> no formato abaixo e use "Codificar em Base64" (modo URL) no texto JSON.</li>
          <li>Ação "Abrir URL": <code class="tiny">{location.origin}{location.pathname}#/importar?d=[base64]</code></li>
          <li>Em Automação, agende para rodar todo dia (ex.: 21:00). O FORGE importa ao abrir.</li>
        </ol>
        <pre class="tiny" style={{ background: 'var(--card-2)', padding: '0.6rem', borderRadius: '0.6rem', overflowX: 'auto' }}>{JSON.stringify(SAMPLE, null, 1)}</pre>
        <p class="tiny faint">Campos aceitos: steps, sleep (h), weight [{'{date, kg}'}], activeKcal, distanceM, water (ml), restingHr. Valores fora de faixas plausíveis são rejeitados.</p>
        <Field label="Testar: cole aqui o JSON (ou base64) gerado pelo Atalho">
          <textarea class="input" rows={3} value={paste} onInput={(e) => setPaste(e.currentTarget.value)} />
        </Field>
        <Button small disabled={!paste.trim()} onClick={() => act(async () => {
          let raw: unknown;
          const t = paste.trim();
          try { raw = JSON.parse(t); } catch {
            raw = decodePayloadParam(t);
          }
          const r = await queueShortcutPayload(repo, raw);
          if (!r.ok) throw new Error(r.error);
          const p = await processHealthInbox(repo);
          await repo.saveSettings({ lastHealthSync: Date.now() });
          toast(p.message);
          setPaste('');
        })}>Importar</Button>
      </Card>
      <Card title={<h3>2. Arquivo de exportação (histórico)</h3>}>
        <ol class="small" style={{ paddingLeft: '1.1rem', margin: 0 }}>
          <li>App Saúde → foto do perfil → <b>Exportar Todos os Dados de Saúde</b>.</li>
          <li>Salve o <b>exportar.zip</b> em Arquivos e selecione-o abaixo.</li>
        </ol>
        <label class="btn block" style={{ cursor: 'pointer', marginTop: '0.6rem' }}>
          {pct != null ? `Processando… ${pct}%` : 'Selecionar export.zip ou export.xml'}
          <input type="file" accept=".zip,.xml,application/zip,text/xml" class="sr-only" disabled={pct != null} onChange={(e) => { const f = e.currentTarget.files?.[0]; if (f) void run(f); e.currentTarget.value = ''; }} />
        </label>
        <p class="tiny faint">Processado no aparelho, em streaming (arquivos grandes funcionam). Importa os últimos 120 dias: passos, distância, energia ativa/basal, FC de repouso, sono, peso, água. Treinos do Apple Watch aparecem como atividade.</p>
      </Card>
      <Card title={<h3>Sem dados inventados</h3>}>
        <p class="small muted" style={{ margin: 0 }}>FC, VFC e VO₂máx só aparecem se vierem de um dispositivo. O FORGE nunca estima esses valores.</p>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ diagnóstico
export function DiagnosticsScreen() {
  const { repo, version } = useServices();
  const q = useQuery(async () => {
    const logs = (await repo.db.getAll<LogEntry>('logs')).sort((a, b) => b.ts - a.ts).slice(0, 80);
    const counts: Record<string, number> = {};
    for (const s of STORE_NAMES) counts[s] = await repo.db.count(s);
    const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
    const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
    return { logs, counts, est, persisted };
  });
  if (q.error) return <div class="screen"><ErrorBox error={q.error} /></div>;
  if (!q.data) return <div class="screen"><Header title="Diagnóstico" back="perfil" /><Loading /></div>;
  const { logs, counts, est, persisted } = q.data;
  return (
    <div class="screen stack">
      <Header title="Diagnóstico" sub={`FORGE ${version}`} back="perfil" />
      <Card title={<h3>Armazenamento</h3>}>
        <div class="list">
          <Row title="Uso" meta={est?.usage != null ? `${fmt(est.usage / 1048576, 1)} MB de ${fmt((est.quota ?? 0) / 1048576)} MB disponíveis` : 'indisponível'} />
          <Row title="Armazenamento persistente" meta={persisted == null ? 'não suportado' : persisted ? 'concedido (o navegador não apaga automaticamente)' : 'não concedido'}
            right={persisted === false ? <Button small onClick={() => act(async () => { const ok = await navigator.storage.persist(); toast(ok ? 'Concedido' : 'O navegador recusou — instale na Tela de Início e use com frequência.', ok ? 'ok' : 'info'); q.reload(); })}>Solicitar</Button> : undefined} />
          <Row title="Modo" meta={isStandalone() ? 'App instalado (Tela de Início)' : isIOS() ? 'Safari — instale na Tela de Início para melhor experiência' : 'Navegador'} />
          <Row title="Service worker" meta={'serviceWorker' in navigator ? (navigator.serviceWorker.controller ? 'ativo (funciona offline)' : 'registrando…') : 'não suportado'} />
        </div>
      </Card>
      <Card title={<h3>Registros por tabela</h3>}>
        <div class="row wrap">{Object.entries(counts).filter(([, n]) => n > 0).map(([k, n]) => <span key={k} class="badge">{k}: {n}</span>)}</div>
      </Card>
      <Card title={<h3>Log técnico</h3>} action={<Button small variant="ghost" onClick={() => act(() => repo.db.clear('logs'), 'Log limpo')}>Limpar</Button>}>
        <p class="tiny faint" style={{ marginTop: 0 }}>Somente códigos de evento e mensagens técnicas; valores de saúde são omitidos automaticamente.</p>
        {logs.length ? <div class="list">{logs.map((l) => <Row key={l.id} title={<span class={l.level === 'error' ? 'red' : l.level === 'warn' ? 'orange' : ''}>{l.code}</span>} meta={`${new Date(l.ts).toLocaleString('pt-BR')}${l.detail ? ` · ${l.detail}` : ''}`} />)}</div> : <Empty title="Sem eventos" />}
        <Button small icon="download" onClick={() => download(new Blob([JSON.stringify(logs, null, 1)], { type: 'application/json' }), `forge-log-${today()}.json`)}>Exportar log</Button>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ base de alimentos
export function FoodDbScreen() {
  const { repo } = useServices();
  const q = useQuery(async () => (await repo.db.getAll<Food>('foods')).filter((f) => f.source !== 'TACO'));
  const meta = repo.tacoMeta;
  return (
    <div class="screen stack">
      <Header title="Base de alimentos" back="perfil" />
      <Card title={<h3>Tabela TACO</h3>}>
        {meta ? (
          <div class="list">
            <Row title="Fonte" meta={meta.source} />
            <Row title="Alimentos" meta={`${meta.count} itens · valores por 100 g (parte comestível)`} />
            <Row title="Medidas caseiras" meta={meta.householdSource} />
            <Row title="Licença / uso" meta={meta.license} />
            <Row title="Versão do arquivo" meta={meta.version} />
          </div>
        ) : <ErrorBox error="Base TACO não carregada. Verifique a conexão na primeira abertura." />}
        <p class="tiny faint">"Tr" (traço) e valores não analisados aparecem como ausentes — nunca como zero inventado.</p>
      </Card>
      <Card title={<h3>Outras fontes</h3>}>
        <div class="list">
          <Row title="Open Food Facts" meta="Produtos industrializados, colaborativo (ODbL). Opcional e marcado como “confira o rótulo”." />
          <Row title="TBCA (USP)" meta="Avaliada: sem API pública/licença clara para redistribuição — não incluída." />
          <Row title="USDA FoodData Central" meta="Avaliada: domínio público, porém em inglês e com alimentos dos EUA; a TACO cobre melhor a dieta brasileira. Não incluída nesta versão." />
        </div>
      </Card>
      <SectionTitle>Seus alimentos ({q.data?.length ?? 0})</SectionTitle>
      {q.data?.length ? (
        <Card>
          <div class="list">
            {q.data.map((f) => <Row key={f.id} title={f.name} meta={`${f.source} · ${f.kcal == null ? '—' : fmt(f.kcal)} kcal/100 g${f.barcode ? ` · EAN ${f.barcode}` : ''}`}
              right={<Button small variant="ghost" onClick={() => act(async () => { if (confirm(`Excluir ${f.name}? Registros antigos mantêm os valores.`)) { await repo.db.delete('foods', f.id); await repo.reloadFoods(); } })}>Excluir</Button>} />)}
          </div>
        </Card>
      ) : <p class="small muted">Alimentos cadastrados manualmente ou vindos do Open Food Facts aparecem aqui.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ sobre
export function AboutScreen() {
  const { version } = useServices();
  return (
    <div class="screen stack">
      <Header title="Sobre o FORGE" sub={`Versão ${version} · ${__BUILD_TIME__.slice(0, 10)}`} back="perfil" />
      <Card>
        <p class="small" style={{ marginTop: 0 }}><b>FORGE — Personal Performance.</b> App pessoal de nutrição, treino, corrida e evolução. Funciona offline, sem conta, sem servidor e sem custo operacional.</p>
        <p class="small muted">O FORGE não substitui nutricionista, educador físico ou médico. Em caso de dor no peito, desmaio, palpitações ou falta de ar anormal, procure atendimento (SAMU 192).</p>
      </Card>
      <Card title={<h3>Limitações honestas desta versão (PWA)</h3>}>
        <ul class="small" style={{ paddingLeft: '1.1rem', margin: 0 }}>
          <li>Sem acesso direto ao HealthKit: importação via Atalho/arquivo de exportação.</li>
          <li>Sem widgets, Live Activities, Siri/App Intents ou Apple Watch nativo.</li>
          <li>GPS só com o app aberto e tela ligada.</li>
          <li>Notificações com o app fechado dependem do iOS; use a exportação .ics para alarmes garantidos.</li>
          <li>Reconhecimento de alimentos por foto: registro assistido manual (sem IA de visão paga).</li>
          <li>O FORGE AI é um assistente local por regras (sem modelo de linguagem externo).</li>
        </ul>
      </Card>
      <Card title={<h3>Créditos e licenças</h3>}>
        <ul class="small" style={{ paddingLeft: '1.1rem', margin: 0 }}>
          <li>TACO 4ª ed. — NEPA/UNICAMP (reprodução permitida citando a fonte).</li>
          <li>Medidas caseiras — IBGE, POF 2008-2009.</li>
          <li>Open Food Facts — ODbL (opcional).</li>
          <li>Open-Meteo — CC BY 4.0 (opcional).</li>
          <li>Preact — MIT.</li>
        </ul>
      </Card>
    </div>
  );
}
