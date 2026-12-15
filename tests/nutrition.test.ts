import { describe, expect, it } from 'vitest';
import { bmrMifflin, computeGoal, dayIntake, hydrationTarget, netExerciseKcal, redistribute, remaining, adaptiveMessage } from '../src/core/nutrition';
import { defaultProfile, defaultSettings, DEFAULT_MEAL_SLOTS } from '../src/core/defaults';
import { atwaterKcal, fmt, formatPace, gramsFromMeasure, nutrientsFor, parseNumber, practicalGrams, validateFoodEnergy, normalize, paceSecPerKm } from '../src/core/units';
import type { MealEntry } from '../src/core/types';

describe('Mifflin-St Jeor', () => {
  it('reproduz a basal do perfil inicial (1804 kcal/dia)', () => {
    expect(bmrMifflin('masculino', 80, 175, 19)).toBe(1804);
  });
  it('aplica −161 para feminino', () => {
    expect(bmrMifflin('feminino', 60, 165, 30)).toBe(1320);
  });
});

describe('metas', () => {
  const p = defaultProfile('2026-01-01');
  const s = defaultSettings('2026-01-01');
  const goal = computeGoal({
    profile: p, weightKg: 80, trainingDaysPerWeek: 5, workoutMinutes: 60, runSessionsPerWeek: 2, runMinutes: 30,
    deficitKcal: s.deficitKcal, proteinPerKg: s.proteinPerKg, fatPerKg: s.fatPerKg, waterMl: 1500,
  });
  it('não duplica exercício: basal × fator sem exercício + exercício líquido', () => {
    const b = goal.breakdown;
    expect(b.bmr).toBe(1804);
    expect(b.baseline).toBe(Math.round(1804 * 1.2));
    const weekly = 5 * netExerciseKcal(3.5, 80, 60) + 2 * netExerciseKcal(6, 80, 30);
    expect(b.exerciseDaily).toBe(Math.round(weekly / 7));
    expect(b.tdee).toBe(b.baseline + b.exerciseDaily);
  });
  it('déficit moderado e nunca abaixo do basal', () => {
    expect(goal.kcal).toBeGreaterThanOrEqual(1804);
    expect(goal.breakdown.tdee - goal.kcal).toBeLessThanOrEqual(500);
  });
  it('macros fecham as calorias (±10 kcal)', () => {
    expect(Math.abs(goal.proteinG * 4 + goal.fatG * 9 + goal.carbG * 4 - goal.kcal)).toBeLessThanOrEqual(10);
    expect(goal.proteinG).toBe(144);
    expect(goal.fiberG).toBeGreaterThanOrEqual(25);
  });
  it('aplica piso no basal com déficit agressivo', () => {
    const g = computeGoal({ profile: { ...p, baseActivityFactor: 1.0 }, weightKg: 80, trainingDaysPerWeek: 0, workoutMinutes: 0, runSessionsPerWeek: 0, runMinutes: 0, deficitKcal: 1000, proteinPerKg: 1.8, fatPerKg: 0.8, waterMl: 2000 });
    expect(g.kcal).toBeGreaterThanOrEqual(1800);
    expect(g.breakdown.floorApplied || g.breakdown.deficit <= g.breakdown.tdee * 0.25).toBe(true);
  });
});

describe('hidratação progressiva', () => {
  const h = { startMl: 1500, stepMl: 250, targetMl: 2800, startDate: '2026-01-01' };
  it('sobe um degrau por semana até a meta', () => {
    expect(hydrationTarget(h, '2026-01-01')).toBe(1500);
    expect(hydrationTarget(h, '2026-01-08')).toBe(1750);
    expect(hydrationTarget(h, '2026-03-30')).toBe(2800);
  });
});

describe('restante e redistribuição', () => {
  const entry = (slot: any, kcal: number, protein: number): MealEntry => ({ id: Math.random() + '', date: '2026-01-01', slot, mealId: 'm', foodId: 'f', foodName: 'x', grams: 100, kcal, protein, fat: 5, carbs: 20, fiber: 2, source: 'manual', dataSource: 'TACO', uncertain: false, ts: 0 });
  it('soma por refeição e calcula restante', () => {
    const intake = dayIntake([entry('cafe', 400, 20), entry('almoco', 700, 40)]);
    expect(intake.kcal).toBe(1100);
    expect(intake.bySlot['cafe'].kcal).toBe(400);
    const r = remaining({ kcal: 2000, proteinG: 144, fatG: 64, carbG: 200, fiberG: 28 }, intake);
    expect(r.kcal).toBe(900);
    expect(r.protein).toBe(84);
  });
  it('salgado no café não zera o dia: refeições principais mantêm porção mínima', () => {
    const plan = redistribute(DEFAULT_MEAL_SLOTS, new Set(['cafe']), -200, 8 * 60);
    const jantar = plan.find((p) => p.slot === 'jantar')!;
    expect(jantar.kcal).toBeGreaterThanOrEqual(250);
    expect(adaptiveMessage(remaining({ kcal: 2000, proteinG: 144, fatG: 64, carbG: 200, fiberG: 28 }, { kcal: 2400, protein: 90, fat: 80, carbs: 300, fiber: 10 }), 20)).toMatch(/Sem jejum/);
  });
});

describe('unidades', () => {
  it('lê números em formato brasileiro', () => {
    expect(parseNumber('79,4')).toBe(79.4);
    expect(parseNumber('1.234,5')).toBe(1234.5);
    expect(parseNumber('abc')).toBeNull();
  });
  it('calcula nutrientes por grama e sinaliza dado incompleto', () => {
    const n = nutrientsFor({ kcal: 159, protein: 32, fat: 2.5, carbs: 0, fiber: null }, 150);
    expect(n.kcal).toBe(239);
    expect(n.protein).toBe(48);
    expect(nutrientsFor({ kcal: null, protein: 1, fat: 1, carbs: 1, fiber: 1 }, 100).incomplete).toBe(true);
  });
  it('valida energia de cadastro manual por Atwater', () => {
    expect(atwaterKcal(10, 20, 5)).toBe(165);
    expect(validateFoodEnergy(165, 10, 20, 5)).toBeNull();
    expect(validateFoodEnergy(400, 10, 20, 5)).toMatch(/divergem/);
  });
  it('medidas caseiras e arredondamento prático', () => {
    expect(gramsFromMeasure({ n: 'concha', g: 140 }, 1.5)).toBe(210);
    expect(practicalGrams(123)).toBe(120);
    expect(practicalGrams(13)).toBe(15);
  });
  it('ritmo e formatação', () => {
    expect(formatPace(paceSecPerKm(5000, 1800))).toBe(`6'00"`);
    expect(formatPace(null)).toBe('—');
    expect(normalize('Feijão, Carioca')).toBe('feijao carioca');
    expect(fmt(1234.5, 1)).toMatch(/1\.234,5/);
  });
});
