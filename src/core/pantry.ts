import type { Food, MealEntry, PantryItem, PantryUnit, ShoppingItem } from './types';
import type { PlannedMeal } from './mealplan';
import { normalize, round } from './units';

export const PANTRY_CATEGORIES = ['Hortifrúti', 'Carnes e ovos', 'Laticínios', 'Grãos e cereais', 'Padaria', 'Mercearia', 'Bebidas', 'Congelados', 'Suplementos', 'Outros'];

export function categoryForFood(food: Pick<Food, 'category' | 'name'>): string {
  const c = food.category;
  if (/Verduras|Frutas/.test(c)) return 'Hortifrúti';
  if (/Carnes|Ovos|Pescados/.test(c)) return 'Carnes e ovos';
  if (/Leite/.test(c)) return 'Laticínios';
  if (/Cereais|Leguminosas/.test(c)) return /Pão/.test(food.name) ? 'Padaria' : 'Grãos e cereais';
  if (/Bebidas/.test(c)) return 'Bebidas';
  if (/Gorduras|Açucarados|Miscelâneas|Nozes/.test(c)) return 'Mercearia';
  return 'Outros';
}

/** Item da despensa correspondente a um alimento registrado (por id ou nome base). */
export function matchPantry(pantry: PantryItem[], foodId: string, foodName: string): PantryItem | undefined {
  const byId = pantry.find((p) => p.foodId === foodId);
  if (byId) return byId;
  const first = normalize(foodName).split(' ')[0];
  if (first.length < 3) return undefined;
  return pantry.find((p) => {
    if (p.foodId) return false;
    const pf = normalize(p.name).split(' ')[0];
    return pf.length >= 3 && (pf.startsWith(first) || first.startsWith(pf));
  });
}

/** Quanto descontar (na unidade do item) para um registro de refeição. */
export function deductionFor(item: PantryItem, grams: number): number {
  if (item.unit === 'un') return item.gramsPerUnit ? round(grams / item.gramsPerUnit, 2) : 0;
  return round(grams, 1);
}

export interface PantryDeduction {
  itemId: string;
  name: string;
  before: number;
  after: number;
  unit: PantryUnit;
}

/** Desconto automático mediante registro (só desconta o que estiver vinculado na despensa). */
export function applyDeduction(pantry: PantryItem[], entry: Pick<MealEntry, 'foodId' | 'foodName' | 'grams'>): { updated: PantryItem | null; deduction: PantryDeduction | null } {
  const item = matchPantry(pantry, entry.foodId, entry.foodName);
  if (!item) return { updated: null, deduction: null };
  const amount = deductionFor(item, entry.grams);
  if (amount <= 0) return { updated: null, deduction: null };
  const after = Math.max(0, round(item.qty - amount, 2));
  return { updated: { ...item, qty: after, updatedAt: Date.now() }, deduction: { itemId: item.id, name: item.name, before: item.qty, after, unit: item.unit } };
}

export function lowStock(pantry: PantryItem[]): PantryItem[] {
  return pantry.filter((p) => p.qty <= p.lowAt);
}

/**
 * Lista semanal: soma ingredientes do cardápio planejado, subtrai a despensa,
 * inclui itens em estoque baixo. Nunca presume que algo foi comprado.
 */
export function buildShoppingList(week: PlannedMeal[][], pantry: PantryItem[]): ShoppingItem[] {
  const need = new Map<string, { name: string; grams: number; category: string; foodId: string }>();
  for (const day of week)
    for (const meal of day)
      for (const it of meal.suggestion?.items ?? []) {
        const key = it.food.id;
        const cur = need.get(key) ?? { name: it.food.name, grams: 0, category: categoryForFood(it.food), foodId: it.food.id };
        cur.grams += it.grams;
        need.set(key, cur);
      }
  const items: ShoppingItem[] = [];
  for (const n of need.values()) {
    const p = matchPantry(pantry, n.foodId, n.name);
    let have = 0;
    if (p) have = p.unit === 'un' ? (p.gramsPerUnit ? p.qty * p.gramsPerUnit : 0) : p.qty;
    const missing = n.grams - have;
    if (missing <= 0) continue;
    const qty = missing >= 1000 ? round(missing / 100) * 100 : round(missing / 50) * 50 || 50;
    items.push({ id: `si-${n.foodId}`, name: n.name, qty, unit: 'g', category: n.category, checked: false, foodId: n.foodId, reason: p ? `cardápio da semana (tem ${round(have)} g)` : 'cardápio da semana' });
  }
  for (const p of lowStock(pantry)) {
    if (items.some((i) => i.foodId && i.foodId === p.foodId)) continue;
    items.push({ id: `si-low-${p.id}`, name: p.name, qty: Math.max(p.lowAt * 2 - p.qty, 1), unit: p.unit, category: p.category, checked: false, foodId: p.foodId, reason: 'estoque baixo' });
  }
  return items.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

export function shoppingText(title: string, items: ShoppingItem[]): string {
  const groups = new Map<string, ShoppingItem[]>();
  for (const i of items.filter((x) => !x.checked)) groups.set(i.category, [...(groups.get(i.category) ?? []), i]);
  const lines = [`🛒 ${title}`];
  for (const [cat, list] of groups) {
    lines.push('', `*${cat}*`);
    for (const i of list) lines.push(`• ${i.name} — ${formatQty(i.qty, i.unit)}`);
  }
  lines.push('', '(gerado pelo FORGE)');
  return lines.join('\n');
}

export function formatQty(qty: number, unit: PantryUnit): string {
  if (unit === 'un') return `${qty} un`;
  if (qty >= 1000) return `${round(qty / 1000, 2).toLocaleString('pt-BR')} ${unit === 'g' ? 'kg' : 'L'}`;
  return `${round(qty)} ${unit}`;
}

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function listCost(items: ShoppingItem[]): number | null {
  const priced = items.filter((i) => i.price != null);
  return priced.length ? round(priced.reduce((a, i) => a + (i.price ?? 0), 0), 2) : null;
}
