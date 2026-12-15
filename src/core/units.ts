import type { Food, HouseholdMeasure } from './types';

export interface Nutrients {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
}

export const ZERO: Nutrients = { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 };

export function round(n: number, decimals = 0): number {
  const f = 10 ** decimals;
  return Math.round((n + Number.EPSILON) * f) / f;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Converte número em formato brasileiro ("79,4") ou internacional. */
export function parseNumber(input: string | number | null | undefined): number | null {
  if (input == null) return null;
  if (typeof input === 'number') return Number.isFinite(input) ? input : null;
  const s = input.trim().replace(/\s/g, '');
  if (!s) return null;
  // "1.234,5" -> 1234.5 ; "1,5" -> 1.5 ; "1.5" -> 1.5
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export function fmt(n: number | null | undefined, decimals = 0): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return n.toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** Nutrientes de `grams` de um alimento (valores da base são por 100 g). */
export function nutrientsFor(food: Pick<Food, 'kcal' | 'protein' | 'fat' | 'carbs' | 'fiber'>, grams: number): Nutrients & { incomplete: boolean } {
  const k = grams / 100;
  const v = (x: number | null) => (x == null ? 0 : x * k);
  return {
    kcal: round(v(food.kcal)),
    protein: round(v(food.protein), 1),
    fat: round(v(food.fat), 1),
    carbs: round(v(food.carbs), 1),
    fiber: round(v(food.fiber), 1),
    incomplete: food.kcal == null || food.protein == null || food.carbs == null || food.fat == null,
  };
}

export function sumNutrients(list: Partial<Nutrients>[]): Nutrients {
  const out = { ...ZERO };
  for (const n of list) {
    out.kcal += n.kcal ?? 0;
    out.protein += n.protein ?? 0;
    out.fat += n.fat ?? 0;
    out.carbs += n.carbs ?? 0;
    out.fiber += n.fiber ?? 0;
  }
  return { kcal: round(out.kcal), protein: round(out.protein, 1), fat: round(out.fat, 1), carbs: round(out.carbs, 1), fiber: round(out.fiber, 1) };
}

/** Calorias a partir de macros (Atwater: 4/4/9). Usado para validar cadastro manual. */
export function atwaterKcal(protein: number, carbs: number, fat: number): number {
  return round(protein * 4 + carbs * 4 + fat * 9);
}

/** Retorna uma mensagem se kcal informadas divergem muito das macros (cadastro manual). */
export function validateFoodEnergy(kcal: number, protein: number, carbs: number, fat: number): string | null {
  const est = atwaterKcal(protein, carbs, fat);
  if (kcal <= 0 && est <= 0) return 'Informe calorias ou macronutrientes.';
  if (est === 0) return null;
  const diff = Math.abs(kcal - est) / Math.max(est, 1);
  return diff > 0.25 ? `As calorias (${fmt(kcal)} kcal) divergem das macros (≈ ${fmt(est)} kcal por 4/4/9). Confira o rótulo.` : null;
}

export function measureLabel(m: HouseholdMeasure, qty: number): string {
  const q = qty === 1 ? '1' : fmt(qty, qty % 1 ? 1 : 0);
  return `${q} ${m.n} (${fmt(m.g * qty, m.g * qty < 10 ? 1 : 0)} g)`;
}

/** Converte medida caseira -> gramas. */
export function gramsFromMeasure(m: HouseholdMeasure, qty: number): number {
  return round(m.g * qty, 1);
}

/** Arredonda gramas para valores práticos de pesagem. */
export function practicalGrams(g: number): number {
  if (g < 20) return Math.max(5, round(g / 5) * 5);
  if (g < 100) return round(g / 5) * 5;
  return round(g / 10) * 10;
}

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function paceSecPerKm(distanceM: number, seconds: number): number | null {
  if (distanceM < 50 || seconds <= 0) return null;
  return seconds / (distanceM / 1000);
}

export function formatPace(secPerKm: number | null): string {
  if (secPerKm == null || !Number.isFinite(secPerKm)) return '—';
  const m = Math.floor(secPerKm / 60);
  const s = Math.round(secPerKm % 60);
  return s === 60 ? `${m + 1}'00"` : `${m}'${String(s).padStart(2, '0')}"`;
}

export function kmhToPace(kmh: number): number | null {
  return kmh > 0 ? 3600 / kmh : null;
}
