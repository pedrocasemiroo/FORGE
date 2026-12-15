import { test, expect, type Page } from '@playwright/test';

/** Erros de console/página falham o teste (sem erros silenciosos). */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

async function onboard(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByLabel('peso de hoje').fill('80');
  await page.getByRole('button', { name: 'Começar' }).click();
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
}

/**
 * Data e hora fixas (terça, 10:00 em São Paulo): a tela Hoje muda conforme o horário
 * (lembretes, refeição, treino do dia). Sem isso o resultado dependeria da hora do CI.
 * O relógio segue andando normalmente a partir desse instante.
 */
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-15T10:00:00-03:00') });
});

const go = (page: Page, path: string) => page.evaluate((h) => { location.hash = `#/${h}`; }, path);

test('onboarding e painel de hoje com dados do perfil', async ({ page }) => {
  const errors = watchErrors(page);
  await onboard(page);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Pedro');
  await expect(page.getByText('kcal restantes')).toBeVisible();
  await expect(page.getByText('Concerta', { exact: true })).toBeVisible();
  await expect(page.getByText('Mirtazapina', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('registrar alimento TACO pela busca e ver no diário', async ({ page }) => {
  const errors = watchErrors(page);
  await onboard(page);
  await page.getByRole('button', { name: 'Registro rápido' }).click();
  await page.getByRole('button', { name: /Refeição/ }).first().click();
  await page.getByLabel('Buscar alimento').fill('arroz integral cozido');
  await page.getByText(/Arroz, integral, cozido/).first().click();
  const grams = page.getByRole('radio', { name: 'Gramas (balança)' });
  if (await grams.isVisible()) await grams.click();
  await page.getByLabel('gramas').fill('150');
  await page.getByRole('button', { name: /^Adicionar em/ }).click();
  await expect(page.getByText(/adicionado ·/)).toBeVisible();
  await go(page, 'nutricao/diario');
  await expect(page.getByText(/Arroz, integral, cozido/).first()).toBeVisible();
  await expect(page.getByText(/150 g/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('água rápida, desfazer e medicamento marcado', async ({ page }) => {
  await onboard(page);
  await page.getByRole('button', { name: '+300 ml' }).click();
  await expect(page.getByText('300 / 1.500 ml')).toBeVisible();
  await page.getByRole('button', { name: 'Marcar Concerta como tomado' }).click();
  await expect(page.getByText('Tomado').first()).toBeVisible();
  await page.getByRole('button', { name: 'Desfazer registro de Concerta' }).click();
  await expect(page.getByRole('button', { name: 'Marcar Concerta como tomado' })).toBeVisible();
  await expect(page.getByText('300 / 1.500 ml')).toBeVisible();
});

test('assistente registra água por texto', async ({ page }) => {
  await onboard(page);
  await page.getByRole('button', { name: 'FORGE AI — assistente' }).click();
  await page.getByLabel('Mensagem para o FORGE AI').fill('bebi 500 ml de água');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await page.getByRole('button', { name: 'Fechar' }).click();
  await expect(page.getByText('500 / 1.500 ml')).toBeVisible();
});

test('treino: iniciar, registrar série e finalizar', async ({ page }) => {
  const errors = watchErrors(page);
  await onboard(page);
  await go(page, 'treino');
  await page.getByText('A · Superiores A').click();
  await page.getByRole('button', { name: 'Treinar agora' }).click();
  await expect(page.getByRole('heading', { name: 'Treino A' })).toBeVisible();
  await page.getByLabel('Carga série 1').first().fill('20');
  await page.getByLabel('Repetições série 1').first().fill('10');
  await page.getByLabel('RIR série 1').first().fill('2');
  await page.getByRole('button', { name: 'Concluir série 1' }).first().click();
  await expect(page.getByRole('timer')).toBeVisible();
  await page.getByRole('button', { name: 'Pular' }).click();
  await page.getByRole('button', { name: 'Finalizar treino' }).click();
  await page.getByRole('radio', { name: '6', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar treino' }).click();
  await expect(page.getByText(/Treino salvo/)).toBeVisible();
  await go(page, 'treino/historico');
  await expect(page.getByText('Recordes pessoais')).toBeVisible();
  await expect(page.getByText(/20(,0)? kg × 10/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('corrida na esteira com pós-treino', async ({ page }) => {
  await onboard(page);
  await go(page, 'treino/corrida/ao-vivo?modo=esteira');
  await page.getByRole('button', { name: 'Começar' }).click();
  await page.waitForTimeout(1500);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Encerrar' }).click();
  await expect(page.getByRole('heading', { name: 'Corrida concluída' })).toBeVisible();
  await page.getByLabel('distância').fill('2,5');
  await page.getByRole('button', { name: 'Salvar corrida' }).click();
  await expect(page.getByText('2,50 km')).toBeVisible();
});

test('importação do Atalho do iOS via URL com deduplicação', async ({ page }) => {
  await onboard(page);
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  const payload = Buffer.from(JSON.stringify({ v: 1, steps: { [today]: 8432 } })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  await go(page, `importar?d=${payload}`);
  await expect(page.getByText(/Apple Saúde:/)).toBeVisible();
  await expect(page.getByText('8.432')).toBeVisible();
  await go(page, `importar?d=${payload}`);
  await expect(page.getByText('8.432')).toBeVisible();
});

test('payload malicioso do Atalho é recusado', async ({ page }) => {
  await onboard(page);
  const bad = Buffer.from(JSON.stringify({ v: 1, steps: { '2026-01-01': 9999999 } })).toString('base64');
  await go(page, `importar?d=${encodeURIComponent(bad)}`);
  await expect(page.getByText(/Importação recusada/)).toBeVisible();
});

test('backup: exportar, apagar tudo e restaurar', async ({ page }) => {
  await onboard(page);
  await page.getByRole('button', { name: '+500 ml' }).click();
  await go(page, 'perfil/dados');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Gerar backup/ }).click()]);
  const file = await dl.path();
  expect(dl.suggestedFilename()).toMatch(/^forge-backup-.*\.forge\.json$/);
  page.on('dialog', (d) => (d.type() === 'prompt' ? d.accept('APAGAR') : d.accept()));
  await page.getByRole('button', { name: 'Apagar tudo' }).click();
  await expect(page.getByRole('button', { name: 'Continuar' })).toBeVisible({ timeout: 15000 });
  await onboard(page);
  await expect(page.getByText('0 / 1.500 ml')).toBeVisible();
  await go(page, 'perfil/dados');
  await page.locator('input[type=file]').setInputFiles(file!);
  await expect(page.getByText(/Backup restaurado/)).toBeVisible();
  await page.waitForLoadState('load');
  await go(page, 'hoje');
  await expect(page.getByText('500 / 1.500 ml')).toBeVisible({ timeout: 15000 });
});

test('bloqueio por PIN', async ({ page }) => {
  await onboard(page);
  await go(page, 'perfil/seguranca');
  await page.getByLabel('PIN', { exact: true }).fill('2580');
  await page.getByLabel('Repita').fill('2580');
  await page.getByRole('button', { name: 'Ativar bloqueio com PIN' }).click();
  await expect(page.getByText('Bloquear ao abrir')).toBeVisible();
  await page.reload();
  await expect(page.locator('.pinpad')).toBeVisible();
  for (const d of '2580') await page.getByRole('button', { name: d, exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
});

test('funciona offline após a primeira visita', async ({ page, context }) => {
  await onboard(page);
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 }).catch(async () => {
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15000 });
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
  await go(page, 'nutricao');
  await expect(page.getByRole('heading', { name: 'Nutrição' })).toBeVisible();
  await context.setOffline(false);
});

test('todas as telas abrem sem erros', async ({ page }) => {
  const errors = watchErrors(page);
  await onboard(page);
  for (const r of ['nutricao/cardapio', 'nutricao/receitas', 'nutricao/despensa', 'nutricao/compras', 'treino/exercicios', 'treino/corrida', 'evolucao', 'evolucao/revisao', 'evolucao/relatorios', 'evolucao/fotos', 'evolucao/medidas', 'perfil/metas', 'perfil/rotina', 'perfil/medicamentos', 'perfil/notificacoes', 'perfil/autopilot', 'perfil/memoria', 'perfil/saude', 'perfil/alimentos', 'perfil/diagnostico', 'perfil/sobre', 'hoje/briefing', 'hoje/noite']) {
    await go(page, r);
    await expect(page.locator('main h1')).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/NaN|undefined|\[object Object\]/);
  }
  expect(errors).toEqual([]);
});
