/// <reference types="node" />
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Database, listSnapshots } from '../src/data/db';
import { Repo } from '../src/data/repo';
import { Engine } from '../src/data/engine';
import { hashPin, verifyPin, encryptJSON, decryptJSON } from '../src/data/security';
import { queueShortcutPayload } from '../src/services/healthSync';
import { today, addDays } from '../src/core/dates';
import type { TacoFile } from '../src/core/foods';
import type { PantryItem, WeeklyReport } from '../src/core/types';

const taco = JSON.parse(readFileSync(new URL('../public/data/taco.json', import.meta.url), 'utf8')) as TacoFile;
let n = 0;

async function fresh() {
  const db = new Database(`forge-test-${++n}`);
  await db.open();
  const repo = new Repo(db);
  await repo.init(taco);
  const engine = new Engine(repo);
  engine.start();
  return { db, repo, engine };
}

describe('persistência e fluxos integrados', () => {
  let ctx: Awaited<ReturnType<typeof fresh>>;
  beforeEach(async () => {
    ctx = await fresh();
  });

  it('semeia perfil, metas, plano e lembretes de medicamentos sem dose', async () => {
    const p = await ctx.repo.profile();
    expect(p.name).toBe('Pedro');
    const g = await ctx.repo.goalFor(today());
    expect(g.breakdown!.bmr).toBe(1804);
    const meds = await ctx.db.getAll<any>('medications');
    expect(meds.map((m) => m.name).sort()).toEqual(['Concerta', 'Mirtazapina']);
    expect(meds.every((m) => /não informada/.test(m.dose))).toBe(true);
    expect((await ctx.repo.activePlan())!.days).toHaveLength(5);
    expect(ctx.repo.tacoFoods).toHaveLength(597);
  });

  it('registro de refeição: nutrientes da TACO, despensa descontada, resumo atualizado', async () => {
    const egg = ctx.repo.foodMap.get('taco-488')!;
    await ctx.repo.savePantry({ name: 'Ovos', foodId: 'taco-488', qty: 12, unit: 'un', gramsPerUnit: 50, lowAt: 4, category: 'Carnes e ovos' });
    const e = await ctx.repo.addFood({ date: today(), slot: 'cafe', food: egg, grams: 100 });
    expect(e.kcal).toBe(146);
    expect(e.protein).toBe(13.3);
    const pantry = await ctx.db.getAll<PantryItem>('pantry');
    expect(pantry[0].qty).toBe(10);
    await ctx.repo.addWater(500);
    const s = await ctx.repo.computeSummary(today());
    expect(s.kcal).toBe(146);
    expect(s.waterMl).toBe(500);
    expect(s.mealsLogged).toBe(1);
    const c = await ctx.repo.buildContext(today());
    expect(c.remaining.kcal).toBe(c.goal.kcal - 146);
    const mem = await ctx.db.getAll<any>('memory');
    expect(mem.some((m) => m.key === 'taco-488')).toBe(true);
  });

  it('valida entradas inválidas', async () => {
    await expect(ctx.repo.addWeight(10)).rejects.toThrow(/intervalo/);
    await expect(ctx.repo.addWater(0)).rejects.toThrow();
    await expect(ctx.repo.addFood({ date: today(), slot: 'cafe', food: ctx.repo.foodMap.get('taco-488')!, grams: 0 })).rejects.toThrow();
  });

  it('treino: sessão, séries e conclusão', async () => {
    const plan = (await ctx.repo.activePlan())!;
    const s = await ctx.repo.startSession(plan, 'A');
    await ctx.repo.logSet({ sessionId: s.id, date: today(), exerciseId: 'supino-maquina', setIndex: 0, reps: 10, loadKg: 30, rir: 2, pain: false, completed: true });
    const done = await ctx.repo.finishSession(s.id, { rpe: 7 });
    expect(done.status).toBe('concluido');
    expect((await ctx.repo.lastSetsFor('supino-maquina'))).toHaveLength(1);
  });

  it('backup: exporta e restaura (com e sem criptografia) e cria instantâneo pré-restauração', async () => {
    await ctx.repo.addWeight(79.5);
    const { blob } = await ctx.repo.exportBackup('1.0.0');
    const text = await blob.text();
    await ctx.repo.addWeight(78);
    expect(await ctx.db.count('weights')).toBe(2);
    await ctx.repo.importBackup(text);
    expect(await ctx.db.count('weights')).toBe(1);
    expect((await listSnapshots()).some((s) => s.label === 'pre-restauracao')).toBe(true);

    const enc = await ctx.repo.exportBackup('1.0.0', 'senha-forte-123');
    const etext = await enc.blob.text();
    expect(etext).not.toMatch(/79\.5/);
    await expect(ctx.repo.importBackup(etext)).rejects.toThrow(/senha/);
    await expect(ctx.repo.importBackup(etext, 'errada-errada')).rejects.toThrow(/incorreta/);
    await ctx.repo.importBackup(etext, 'senha-forte-123');
    expect(await ctx.db.count('weights')).toBe(1);
  });

  it('backup adulterado é rejeitado', async () => {
    const { blob } = await ctx.repo.exportBackup('1.0.0');
    const tampered = (await blob.text()).replace('"Pedro"', '"Outro"');
    await expect(ctx.repo.importBackup(tampered)).rejects.toThrow(/integridade/);
  });

  it('Atalho do iOS: importa e deduplica', async () => {
    const d = today();
    expect((await queueShortcutPayload(ctx.repo, { steps: { [d]: 8000 }, weight: [{ date: d, kg: 79.2 }] })).ok).toBe(true);
    await ctx.engine.runAutopilot('manual', 'sincronizacao');
    await queueShortcutPayload(ctx.repo, { steps: { [d]: 8000 }, weight: [{ date: d, kg: 79.2 }] });
    await ctx.engine.runAutopilot('manual', 'sincronizacao');
    expect(await ctx.db.count('weights')).toBe(1);
    expect(await ctx.repo.daySteps(d)).toBe(8000);
  });

  it('Autopilot executa todas as tarefas sem erro e registra histórico', async () => {
    const runs = [];
    for (const k of ['dieta', 'musculacao', 'corrida', 'relatorios', 'lembretes', 'base-nutricional', 'compras', 'briefing', 'revisao-noturna', 'memoria', 'hidratacao', 'revisao-semanal'] as const) {
      runs.push(...(await ctx.engine.runAutopilot('manual', k)));
    }
    expect(runs.filter((r) => r.status === 'erro').map((r) => `${r.task}: ${r.error}`)).toEqual([]);
    expect((await ctx.repo.lastRun('briefing'))!.result).toMatch(/Briefing/);
  });

  it('revisão semanal com aprovação altera meta; rejeição não altera', async () => {
    const g = await ctx.repo.goalFor(today());
    const report: WeeklyReport = { id: 'semanal-x', weekStart: addDays(today(), -7), generatedAt: Date.now(), kind: 'semanal', facts: [], estimates: [], recommendations: [], metrics: {},
      proposals: [
        { id: 'p1', area: 'calorias', title: 'Aumentar', justification: 'teste', evidence: [], change: { field: 'kcal', from: g.kcal, to: g.kcal + 150 }, requiresConfirmation: true, status: 'pendente' },
        { id: 'p2', area: 'calorias', title: 'Reduzir', justification: 'teste', evidence: [], change: { field: 'kcal', from: g.kcal, to: g.kcal - 150 }, requiresConfirmation: true, status: 'pendente' },
      ] };
    await ctx.db.put('weeklyReports', report);
    await ctx.engine.decideProposal('semanal-x', 'p2', false);
    expect((await ctx.repo.goalFor(today())).kcal).toBe(g.kcal);
    await ctx.engine.decideProposal('semanal-x', 'p1', true);
    expect((await ctx.repo.goalFor(today())).kcal).toBe(g.kcal + 150);
  });

  it('integridade detecta e repara órfãos', async () => {
    await ctx.db.put('exerciseSets', { id: 'orfa', sessionId: 'nao-existe', date: today(), exerciseId: 'x', setIndex: 0, reps: 1, loadKg: 1, pain: false, completed: true, ts: 0 });
    expect((await ctx.repo.integrityCheck(true)).join()).toMatch(/sem sessão/);
    expect(await ctx.repo.integrityCheck(false)).toEqual([]);
  });

  it('exclusão total', async () => {
    await ctx.repo.addWeight(80);
    await ctx.repo.wipeAll();
    expect(await ctx.db.count('weights')).toBe(0);
    expect(await ctx.db.count('profile')).toBe(0);
  });
});

describe('banco mais novo que o app', () => {
  it('recusa abrir sem alterar dados', async () => {
    await new Promise<void>((res) => {
      const r = indexedDB.open('forge-future', 99);
      r.onsuccess = () => { r.result.close(); res(); };
    });
    await expect(new Database('forge-future').open()).rejects.toThrow(/mais nova/);
  });
});

describe('segurança', () => {
  it('PIN com PBKDF2', async () => {
    const { hash, salt } = await hashPin('1234');
    expect(await verifyPin('1234', hash, salt)).toBe(true);
    expect(await verifyPin('4321', hash, salt)).toBe(false);
  });
  it('AES-GCM ida e volta', async () => {
    const e = await encryptJSON({ a: 1 }, 'senha-longa');
    expect(await decryptJSON(e, 'senha-longa')).toEqual({ a: 1 });
    await expect(encryptJSON({}, 'curta')).rejects.toThrow();
  });
});
