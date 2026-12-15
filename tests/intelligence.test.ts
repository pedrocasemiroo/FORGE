import { describe, expect, it } from 'vitest';
import { forecast, movingAverage, ema, weekOverWeek, linearRegression } from '../src/core/trends';
import { parseIntent } from '../src/core/assistant';
import { journeyState } from '../src/core/journey';
import { weeklyReview, dayAdherence } from '../src/core/review';
import { addDays } from '../src/core/dates';
import { applyDeduction, buildShoppingList, lowStock, shoppingText, whatsappUrl } from '../src/core/pantry';
import { dailyReminders, remindersToICS } from '../src/core/reminders';
import { defaultSettings, defaultMedications, defaultSupplements } from '../src/core/defaults';
import { aggregateDaily, parseRecordLine, RecordLineParser, validateShortcutPayload } from '../src/core/health';
import { isDue, nextRun, policy, TASK_MAP } from '../src/core/autopilot';
import { learnFromMeal, frequentFoods, observedPatterns } from '../src/core/memory';
import { toCSV } from '../src/core/reports';
import { isValidEAN, fromOpenFoodFacts, searchFoods } from '../src/core/foods';
import type { DailySummary, MealEntry, NutritionGoal, PantryItem, Food } from '../src/core/types';

const series = (start: string, values: number[]) => values.map((v, i) => ({ date: addDays(start, i), value: v }));

describe('tendências e previsões', () => {
  it('avisa insuficiência de dados', () => {
    const f = forecast(series('2026-01-01', [80, 79.8, 79.9]));
    expect(f.status).toBe('insuficiente');
    expect(f.message).toMatch(/insuficientes/);
  });
  it('estima tendência com intervalo de incerteza', () => {
    const vals = Array.from({ length: 21 }, (_, i) => 80 - i * 0.05 + (i % 3 === 0 ? 0.3 : i % 3 === 1 ? -0.2 : 0));
    const f = forecast(series('2026-01-01', vals), { target: 74 });
    expect(f.status).toBe('ok');
    expect(f.weeklyRate!).toBeLessThan(0);
    expect(f.weeklyRateLow!).toBeLessThan(f.weeklyRate!);
    expect(f.weeklyRateHigh!).toBeGreaterThan(f.weeklyRate!);
    expect(f.message).toMatch(/não garantia/);
  });
  it('médias móveis e EMA', () => {
    const s = series('2026-01-01', [80, 81, 79, 80]);
    expect(movingAverage(s, 7).at(-1)!.value).toBe(80);
    expect(ema(s, 0.5)[1].value).toBe(80.5);
    expect(linearRegression(s)!.n).toBe(4);
  });
  it('semana vs semana usa médias, não pesagem isolada', () => {
    const s = series('2026-01-01', [80, 80, 80, 80, 80, 80, 80, 79, 79, 79, 79, 79, 79, 79]);
    const w = weekOverWeek(s, '2026-01-14');
    expect(w.delta).toBe(-1);
  });
});

describe('FORGE AI — interpretação de comandos', () => {
  it.each([
    ['bebi 500 ml de água', { type: 'agua', ml: 500 }],
    ['2 copos de água', { type: 'agua', ml: 500 }],
    ['bebi um litro e meio de água', { type: 'agua', ml: 1500 }],
    ['peso 79,4', { type: 'peso', kg: 79.4 }],
    ['dormi 7 horas', { type: 'sono', hours: 7 }],
    ['fome 8', { type: 'fome', value: 8 }],
    ['o que posso comer agora?', { type: 'o-que-comer' }],
    ['quanto falta de proteína?', { type: 'restante', nutrient: 'proteina' }],
    ['qual o treino de hoje', { type: 'treino-hoje' }],
    ['iniciar corrida', { type: 'corrida', action: 'iniciar' }],
    ['lista de compras', { type: 'compras' }],
    ['como está minha evolução?', { type: 'evolucao' }],
  ])('%s', (text, expected) => expect(parseIntent(text)).toMatchObject(expected));
  it('registro de comida com quantidade e refeição', () => {
    expect(parseIntent('comi 2 ovos no café da manhã')).toMatchObject({ type: 'comida', query: 'ovos', qty: 2, unit: 'un', slot: 'cafe' });
    expect(parseIntent('almocei 150 g de frango grelhado')).toMatchObject({ type: 'comida', qty: 150, unit: 'g', query: 'frango grelhado' });
    expect(parseIntent('comi uma concha de feijão')).toMatchObject({ type: 'comida', unit: 'medida', measure: 'concha', query: 'feijao' });
  });
  it('substituições', () => expect(parseIntent('substituir supino')).toMatchObject({ type: 'substituir', target: 'supino' }));
  it('desconhecido', () => expect(parseIntent('xyz qwe').type).toBe('desconhecido'));
});

describe('jornada 60 dias', () => {
  it('fases', () => {
    expect(journeyState('2026-01-01', '2026-01-01').phase.key).toBe('adaptacao');
    expect(journeyState('2026-01-01', '2026-01-20').phase.key).toBe('consistencia');
    expect(journeyState('2026-01-01', '2026-02-05').phase.key).toBe('evolucao');
    expect(journeyState('2026-01-01', '2026-02-25').phase.key).toBe('consolidacao');
    expect(journeyState('2026-01-01', '2026-03-10').finished).toBe(true);
  });
});

describe('revisão semanal', () => {
  const goal: NutritionGoal = { id: 'g', from: '2026-01-01', kcal: 2000, proteinG: 144, fatG: 64, carbG: 200, fiberG: 28, waterMl: 1750, source: 'calculado', reason: '' };
  const sum = (date: string, p: Partial<DailySummary> = {}): DailySummary => ({ id: date, date, kcal: 2000, protein: 140, fat: 60, carbs: 200, fiber: 25, waterMl: 1700, workoutDone: true, workoutPlanned: true, runDone: false, runDistanceM: 0, medsTaken: 2, medsPlanned: 2, goalKcal: 2000, goalProtein: 144, goalWater: 1750, adherence: 0.9, mealsLogged: 5, computedAt: 0, hungerAvg: 5, ...p });
  const summaries = Array.from({ length: 14 }, (_, i) => sum(addDays('2026-01-01', i)));
  it('não propõe mudança de calorias com uma pesagem isolada', () => {
    const r = weeklyReview({ weekEnd: '2026-01-14', weights: [{ date: '2026-01-14', value: 78 }], waist: [], summaries, strengthChangePct: null, runSessions: 2, goal, weightKg: 80, hydrationNextMl: null });
    expect(r.proposals.filter((p) => p.area === 'calorias')).toHaveLength(0);
    expect(r.estimates.join(' ')).toMatch(/insuficientes/);
  });
  it('perda rápida → propõe aumentar calorias, exigindo confirmação', () => {
    const weights = [...series('2026-01-01', Array(7).fill(80)), ...series('2026-01-08', Array(7).fill(78.9))];
    const r = weeklyReview({ weekEnd: '2026-01-14', weights, waist: [], summaries, strengthChangePct: 2, runSessions: 2, goal, weightKg: 80, hydrationNextMl: null });
    const p = r.proposals.find((x) => x.area === 'calorias')!;
    expect(p.change!.to).toBe(2150);
    expect(p.requiresConfirmation).toBe(true);
  });
  it('estagnado com boa adesão → propõe −150 kcal', () => {
    const weights = [...series('2026-01-01', Array(7).fill(80)), ...series('2026-01-08', Array(7).fill(80))];
    const r = weeklyReview({ weekEnd: '2026-01-14', weights, waist: [], summaries, strengthChangePct: 0, runSessions: 2, goal, weightKg: 80, hydrationNextMl: 2000 });
    expect(r.proposals.find((x) => x.area === 'calorias')!.change!.to).toBe(1850);
  });
  it('adesão diária sem punição (0–1)', () => {
    expect(dayAdherence(sum('2026-01-01'))).toBeGreaterThan(0.8);
    expect(dayAdherence(sum('2026-01-01', { mealsLogged: 0, waterMl: 0, workoutDone: false, medsTaken: 0 }))).toBe(0);
  });
});

describe('despensa e compras', () => {
  const pantry: PantryItem[] = [
    { id: 'p1', name: 'Ovos', foodId: 'taco-488', qty: 12, unit: 'un', gramsPerUnit: 50, lowAt: 4, category: 'Carnes e ovos' },
    { id: 'p2', name: 'Arroz', qty: 300, unit: 'g', lowAt: 500, category: 'Grãos e cereais' },
  ];
  it('desconta ao registrar refeição', () => {
    const { updated } = applyDeduction(pantry, { foodId: 'taco-488', foodName: 'Ovo, de galinha, inteiro, cozido', grams: 100 });
    expect(updated!.qty).toBe(10);
    const r2 = applyDeduction(pantry, { foodId: 'taco-3', foodName: 'Arroz, tipo 1, cozido', grams: 100 });
    expect(r2.updated!.qty).toBe(200);
  });
  it('estoque baixo entra na lista; texto para WhatsApp', () => {
    expect(lowStock(pantry).map((p) => p.id)).toEqual(['p2']);
    const items = buildShoppingList([], pantry);
    expect(items[0].reason).toBe('estoque baixo');
    const txt = shoppingText('Compras', items);
    expect(txt).toMatch(/Arroz/);
    expect(whatsappUrl(txt)).toMatch(/^https:\/\/wa\.me\/\?text=/);
  });
});

describe('lembretes', () => {
  const s = defaultSettings('2026-01-01');
  it('respeita horário silencioso, mas mantém medicamentos', () => {
    const r = dailyReminders({ ...s, notifications: { ...s.notifications, quietHours: { start: '19:00', end: '07:00' } } }, '2026-01-05', defaultMedications(), defaultSupplements(), { workoutToday: true, runToday: false });
    expect(r.find((x) => x.id === 'med-med-mirtazapina-20:00')).toBeTruthy();
    expect(r.find((x) => x.id === 'meal-jantar')).toBeFalsy();
  });
  it('limite diário corta água primeiro', () => {
    const r = dailyReminders({ ...s, notifications: { ...s.notifications, maxPerDay: 5, waterIntervalMin: 45 } }, '2026-01-05', defaultMedications(), [], { workoutToday: true, runToday: false });
    expect(r.filter((x) => !x.critical).length).toBeLessThanOrEqual(3);
  });
  it('gera ICS válido com alarme e recorrência', () => {
    const ics = remindersToICS([{ id: 'x', category: 'agua', time: '09:00', title: 'Água, agora', body: 'Beba; ok' }], '2026-01-05');
    expect(ics).toMatch(/BEGIN:VCALENDAR/);
    expect(ics).toMatch(/RRULE:FREQ=DAILY;UNTIL=20260305T235959/);
    expect(ics).toMatch(/SUMMARY:Água\\, agora/);
    expect(ics).toMatch(/BEGIN:VALARM/);
  });
});

describe('Apple Saúde (importação)', () => {
  const line = (type: string, value: string, unit: string, start: string, end = start, source = 'iPhone') =>
    `<Record type="${type}" sourceName="${source}" unit="${unit}" creationDate="${start}" startDate="${start}" endDate="${end}" value="${value}"/>`;
  it('interpreta registros e normaliza unidades', () => {
    expect(parseRecordLine(line('HKQuantityTypeIdentifierBodyMass', '176.4', 'lb', '2026-01-05 07:30:00 -0300'))!.value).toBeCloseTo(80.01, 1);
    expect(parseRecordLine(line('HKQuantityTypeIdentifierHeight', '175', 'cm', '2026-01-05 07:30:00 -0300'))).toBeNull();
  });
  it('agrega por dia sem somar iPhone + relógio', () => {
    const p = new RecordLineParser();
    p.push(line('HKQuantityTypeIdentifierStepCount', '4000', 'count', '2026-01-05 10:00:00 -0300') + '\n');
    p.push(line('HKQuantityTypeIdentifierStepCount', '3000', 'count', '2026-01-05 15:00:00 -0300') + '\n');
    p.push(line('HKQuantityTypeIdentifierStepCount', '6500', 'count', '2026-01-05 10:00:00 -0300', '2026-01-05 10:00:00 -0300', 'Apple Watch') + '\n');
    p.push(line('HKQuantityTypeIdentifierStepCount', '4000', 'count', '2026-01-05 10:00:00 -0300') + '\n'); // duplicado
    p.push(`<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="iPhone" startDate="2026-01-04 22:00:00 -0300" endDate="2026-01-05 05:30:00 -0300" value="HKCategoryValueSleepAnalysisAsleepCore"/>`);
    p.end();
    const days = aggregateDaily(p.records);
    const d = days.find((x) => x.date === '2026-01-05')!;
    expect(d.steps).toBe(7000);
    expect(d.sleepHours).toBe(7.5);
  });
  it('valida payload do Atalho', () => {
    expect(validateShortcutPayload({ steps: { '2026-01-05': 8000 }, weight: [{ date: '2026-01-05', kg: '79,5' }] }).ok).toBe(true);
    expect(validateShortcutPayload({ steps: { 'ontem': 8000 } }).ok).toBe(false);
    expect(validateShortcutPayload({ weight: [{ date: '2026-01-05', kg: 900 }] }).ok).toBe(false);
  });
});

describe('Autopilot', () => {
  it('política de autonomia: metas sempre exigem confirmação', () => {
    expect(policy('automatica', 'alto')).toBe('propor');
    expect(policy('automatica', 'medio')).toBe('executar');
    expect(policy('assistida', 'medio')).toBe('propor');
    expect(policy('manual', 'medio')).toBe('manual');
    expect(policy('manual', 'baixo')).toBe('executar');
  });
  it('agenda respeita janelas', () => {
    const briefing = TASK_MAP.get('briefing')!;
    expect(isDue(briefing, undefined, new Date(2026, 0, 5, 8))).toBe(true);
    expect(isDue(briefing, undefined, new Date(2026, 0, 5, 15))).toBe(false);
    expect(nextRun(briefing, undefined, new Date(2026, 0, 5, 15))!.getHours()).toBe(5);
  });
});

describe('memória local', () => {
  const entry: MealEntry = { id: 'e', date: '2026-01-05', slot: 'cafe', mealId: 'm', foodId: 'taco-488', foodName: 'Ovo', grams: 100, kcal: 146, protein: 13, fat: 9, carbs: 1, fiber: 0, source: 'manual', dataSource: 'TACO', uncertain: false, ts: new Date(2026, 0, 5, 7, 40).getTime() };
  it('aprende e respeita itens desativados', () => {
    const m1 = learnFromMeal([], entry);
    expect(frequentFoods(m1).get('taco-488')).toBe(1);
    const disabled = m1.map((m) => ({ ...m, enabled: false }));
    expect(learnFromMeal(disabled, entry)).toHaveLength(0);
  });
  it('padrões descritivos, não diagnósticos', () => {
    const h = Array.from({ length: 6 }, (_, i) => ({ ts: new Date(2026, 0, 5 + i, 21).getTime(), hunger: 8, sweetCraving: 7 }));
    expect(observedPatterns(h).join(' ')).toMatch(/noite/);
  });
});

describe('base de alimentos e exportação', () => {
  it('EAN', () => {
    expect(isValidEAN('7891000100103')).toBe(true);
    expect(isValidEAN('7891000100104')).toBe(false);
  });
  it('Open Food Facts sem energia é descartado; com energia vira alimento não verificado', () => {
    expect(fromOpenFoodFacts('1', { nutriments: {} })).toBeNull();
    const f = fromOpenFoodFacts('7891000100103', { product_name: 'Iogurte', nutriments: { 'energy-kcal_100g': 60, proteins_100g: 4 } })!;
    expect(f.verified).toBe(false);
    expect(f.license).toMatch(/ODbL/);
  });
  it('busca tolerante a acentos e sinônimos', () => {
    const foods = [
      { id: 'a', name: 'Feijão, carioca, cozido', kcal: 76 },
      { id: 'b', name: 'Mandioca, cozida', kcal: 125 },
    ] as Food[];
    expect(searchFoods(foods, 'feijao')[0].id).toBe('a');
    expect(searchFoods(foods, 'aipim')[0].id).toBe('b');
  });
  it('CSV escapa aspas e neutraliza fórmulas', () => {
    const csv = toCSV([{ a: 'x,"y"', b: '=SOMA(1)', c: -2 }]);
    expect(csv).toBe('a,b,c\n"x,""y""",\'=SOMA(1),-2');
  });
});
