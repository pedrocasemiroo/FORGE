import type { Food } from './types';
import { normalize } from './units';

export interface TacoFile {
  meta: { source: string; basis: string; householdSource: string; via: string; license: string; count: number; version: number };
  foods: {
    id: string;
    name: string;
    cat: string;
    prep: string | null;
    kcal: number | null;
    p: number | null;
    f: number | null;
    c: number | null;
    fib: number | null;
    na: number | null;
    tr: string;
    m: { n: string; g: number; d?: string }[];
  }[];
}

export function tacoToFoods(file: TacoFile): Food[] {
  return file.foods.map((t) => ({
    id: t.id,
    name: t.name,
    category: t.cat,
    source: 'TACO',
    sourceRef: t.id.replace('taco-', ''),
    prep: t.prep,
    kcal: t.kcal,
    protein: t.p,
    fat: t.f,
    carbs: t.c,
    fiber: t.fib,
    sodium: t.na,
    traces: t.tr,
    measures: t.m,
    verified: true,
    license: 'TACO 4ª ed. NEPA/UNICAMP (reprodução permitida com citação da fonte); medidas: IBGE POF 2008-2009',
  }));
}

/** Sinônimos regionais/coloquiais -> termos usados na TACO. */
export const SYNONYMS: Record<string, string[]> = {
  aipim: ['mandioca'],
  macaxeira: ['mandioca'],
  'batata baroa': ['batata baroa'],
  mandioquinha: ['batata baroa'],
  jerimum: ['abobora'],
  pao: ['pao trigo frances'],
  'pao frances': ['pao trigo frances'],
  'pao de sal': ['pao trigo frances'],
  'pao de forma': ['pao trigo forma'],
  carne: ['carne bovina'],
  'carne moida': ['carne bovina acem moido'],
  bife: ['carne bovina'],
  frango: ['frango peito'],
  ovo: ['ovo de galinha inteiro'],
  ovos: ['ovo de galinha inteiro'],
  arroz: ['arroz tipo 1 cozido'],
  feijao: ['feijao carioca cozido'],
  macarrao: ['macarrao trigo cru'],
  iogurte: ['iogurte natural'],
  leite: ['leite de vaca'],
  tapioca: ['tapioca'],
  refri: ['refrigerante'],
  salgado: ['coxinha', 'pastel', 'empada', 'quibe', 'pao de queijo'],
  peixe: ['merluza', 'pescada', 'tilapia', 'sardinha', 'atum'],
  salada: ['alface', 'tomate', 'pepino'],
  queijo: ['queijo mozarela', 'queijo minas'],
};

export interface SearchHit {
  food: Food;
  score: number;
}

/** Busca tolerante a acentos, com prioridade para favoritos, histórico e preparo cozido/pronto. */
export function searchFoods(foods: Food[], query: string, opts: { favorites?: Set<string>; frequency?: Map<string, number>; limit?: number } = {}): Food[] {
  const q = normalize(query);
  if (!q) return [];
  const terms = [q, ...(SYNONYMS[q] ?? [])];
  const hits: SearchHit[] = [];
  for (const food of foods) {
    const name = normalize(food.name);
    let best = 0;
    for (const t of terms) {
      const words = t.split(' ');
      if (name === t) best = Math.max(best, 100);
      else if (name.startsWith(t)) best = Math.max(best, 80);
      else if (words.every((w) => name.includes(w))) best = Math.max(best, 60 - (t === q ? 0 : 5));
    }
    if (best === 0) continue;
    if (opts.favorites?.has(food.id)) best += 25;
    best += Math.min(20, (opts.frequency?.get(food.id) ?? 0) * 2);
    if (/cozid|grelhad|assad|pronto/.test(name)) best += 3;
    if (/\bcru\b|crua/.test(name)) best -= 2;
    if (food.kcal == null) best -= 30; // sem valor publicado: aparece por último
    best -= name.length / 40; // nomes mais curtos primeiro
    hits.push({ food, score: best });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, opts.limit ?? 30).map((h) => h.food);
}

/** Mapeia produto do Open Food Facts (ODbL) para Food. Retorna null se faltar energia. */
export function fromOpenFoodFacts(code: string, product: Record<string, any>): Food | null {
  const n = product?.nutriments ?? {};
  const kcal = num(n['energy-kcal_100g']) ?? (num(n['energy_100g']) != null ? Math.round(num(n['energy_100g'])! / 4.184) : null);
  if (kcal == null) return null;
  const serving = num(product.serving_quantity);
  return {
    id: `off-${code}`,
    name: [product.product_name_pt || product.product_name || 'Produto', product.brands].filter(Boolean).join(' — '),
    category: 'Industrializados (Open Food Facts)',
    source: 'Open Food Facts',
    sourceRef: code,
    barcode: code,
    kcal,
    protein: num(n.proteins_100g),
    fat: num(n.fat_100g),
    carbs: num(n.carbohydrates_100g),
    fiber: num(n.fiber_100g),
    sodium: num(n.sodium_100g) != null ? Math.round(num(n.sodium_100g)! * 1000) : null,
    measures: serving ? [{ n: 'porção do rótulo', g: serving, d: product.serving_size || 'rótulo' }] : [],
    verified: false,
    license: 'Open Food Facts — ODbL (dados colaborativos; confira o rótulo)',
  };
}

function num(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : (v as number);
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

export function isValidEAN(code: string): boolean {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}
