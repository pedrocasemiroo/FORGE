import type { Food, MealSlot, MealSlotConfig, PantryItem, Recipe } from './types';
import { normalize, nutrientsFor, practicalGrams, round, sumNutrients, type Nutrients } from './units';

export interface TemplateIngredient {
  foodId: string; // id TACO
  grams: number; // peso no estado indicado pelo alimento (cru/cozido)
  scalable: boolean;
  label?: string; // medida caseira de referência
}

export interface MealTemplate {
  id: string;
  title: string;
  slots: MealSlot[];
  ingredients: TemplateIngredient[];
  tags: ('pre-treino' | 'pos-treino' | 'volume' | 'doce' | 'marmita' | 'economico' | 'rapido' | 'preferido' | 'proteico')[];
  howTo: string;
  recipeId?: string;
}

// Combinações originais com alimentos familiares ao perfil. Valores sempre calculados pela TACO.
export const TEMPLATES: MealTemplate[] = [
  { id: 't-ovos-pao-banana', title: 'Ovos mexidos + pão francês + banana', slots: ['cafe'], tags: ['proteico', 'economico', 'rapido'],
    ingredients: [{ foodId: 'taco-488', grams: 100, scalable: true, label: '2 ovos' }, { foodId: 'taco-53', grams: 50, scalable: true, label: '1 pão' }, { foodId: 'taco-182', grams: 75, scalable: false, label: '1 banana prata' }],
    howTo: 'Mexa os ovos em frigideira antiaderente com pouco ou nenhum óleo. Pese o pão e a banana.' },
  { id: 't-tapioca-frango', title: 'Tapioca com frango desfiado e tomate', slots: ['cafe', 'lanche-tarde', 'pre-treino'], tags: ['preferido', 'rapido'],
    ingredients: [{ foodId: 'taco-551', grams: 50, scalable: true, label: '1 unidade' }, { foodId: 'taco-408', grams: 60, scalable: true }, { foodId: 'taco-157', grams: 30, scalable: false }],
    howTo: 'Recheie a tapioca com frango cozido desfiado e tomate picado. Valor da TACO para "tapioca com manteiga".' },
  { id: 't-iogurte-aveia-banana', title: 'Iogurte natural + aveia + banana', slots: ['cafe', 'lanche-manha', 'lanche-tarde', 'pre-treino'], tags: ['doce', 'rapido', 'pre-treino'],
    ingredients: [{ foodId: 'taco-448', grams: 170, scalable: true, label: '1 pote' }, { foodId: 'taco-7', grams: 30, scalable: true, label: '2 colheres de sopa' }, { foodId: 'taco-182', grams: 75, scalable: false }],
    howTo: 'Misture tudo; canela ajuda na vontade de doce sem acrescentar açúcar.' },
  { id: 't-maca-iogurte', title: 'Maçã + iogurte natural', slots: ['lanche-manha', 'lanche-tarde'], tags: ['doce', 'volume', 'rapido'],
    ingredients: [{ foodId: 'taco-222', grams: 150, scalable: false, label: '1 maçã' }, { foodId: 'taco-448', grams: 170, scalable: true }],
    howTo: 'Lanche prático para levar ao trabalho (iogurte na geladeira).' },
  { id: 't-banana-pao-ovo', title: 'Pão integral com ovo cozido + fruta', slots: ['lanche-manha', 'pre-treino', 'lanche-tarde'], tags: ['economico', 'proteico', 'pre-treino'],
    ingredients: [{ foodId: 'taco-52', grams: 50, scalable: true, label: '2 fatias' }, { foodId: 'taco-488', grams: 45, scalable: true, label: '1 ovo' }, { foodId: 'taco-182', grams: 75, scalable: false }],
    howTo: 'Ovos cozidos podem ser preparados no domingo para a semana.' },
  { id: 't-marmita-frango', title: 'Marmita: arroz, feijão, frango grelhado e salada', slots: ['almoco', 'jantar'], tags: ['marmita', 'economico', 'proteico', 'volume'],
    ingredients: [{ foodId: 'taco-3', grams: 120, scalable: true, label: '≈ 2½ colheres de servir' }, { foodId: 'taco-561', grams: 140, scalable: true, label: '1 concha' }, { foodId: 'taco-410', grams: 120, scalable: true, label: '1 filé' }, { foodId: 'taco-78', grams: 30, scalable: false }, { foodId: 'taco-157', grams: 50, scalable: false }],
    howTo: 'Monte na marmita com a salada em pote separado. Esquente no micro-ondas só o quente.' },
  { id: 't-marmita-carne', title: 'Marmita: arroz, feijão, carne magra e legumes', slots: ['almoco', 'jantar'], tags: ['marmita', 'proteico', 'volume'],
    ingredients: [{ foodId: 'taco-3', grams: 120, scalable: true }, { foodId: 'taco-561', grams: 140, scalable: true }, { foodId: 'taco-377', grams: 110, scalable: true, label: '1 bife' }, { foodId: 'taco-109', grams: 60, scalable: false }, { foodId: 'taco-100', grams: 60, scalable: false }],
    howTo: 'Patinho grelhado com cenoura e brócolis cozidos no vapor ou micro-ondas.' },
  { id: 't-frango-xadrez', title: 'Frango xadrez caseiro com arroz', slots: ['almoco', 'jantar'], tags: ['preferido', 'proteico', 'marmita'], recipeId: 'r-frango-xadrez',
    ingredients: [{ foodId: 'taco-410', grams: 130, scalable: true }, { foodId: 'taco-144', grams: 40, scalable: false }, { foodId: 'taco-145', grams: 40, scalable: false }, { foodId: 'taco-107', grams: 40, scalable: false }, { foodId: 'taco-3', grams: 120, scalable: true }, { foodId: 'taco-272', grams: 5, scalable: false, label: '1 colher de chá' }],
    howTo: 'Ver receita "Frango xadrez caseiro".' },
  { id: 't-ragu-macarrao', title: 'Ragu de carne moída com macarrão', slots: ['almoco', 'jantar'], tags: ['preferido', 'proteico', 'economico'], recipeId: 'r-ragu',
    ingredients: [{ foodId: 'taco-326', grams: 110, scalable: true }, { foodId: 'taco-159', grams: 60, scalable: false }, { foodId: 'taco-40', grams: 70, scalable: true, label: 'pesar cru' }, { foodId: 'taco-78', grams: 30, scalable: false }],
    howTo: 'Macarrão pesado CRU (a TACO não traz macarrão cozido simples). Ver receita "Ragu".' },
  { id: 't-empanado-forno', title: 'Frango empanado (milanesa) + arroz + salada', slots: ['almoco', 'jantar'], tags: ['preferido'], recipeId: 'r-empanado',
    ingredients: [{ foodId: 'taco-401', grams: 120, scalable: true }, { foodId: 'taco-3', grams: 100, scalable: true }, { foodId: 'taco-78', grams: 40, scalable: false }, { foodId: 'taco-157', grams: 60, scalable: false }],
    howTo: 'Valor da TACO para "frango, filé à milanesa". Assado no forno/airfryer tende a ter menos gordura que o frito (estimativa).' },
  { id: 't-churrasco', title: 'Churrasco equilibrado: carne magra, mandioca e vinagrete', slots: ['almoco', 'jantar'], tags: ['preferido', 'proteico'],
    ingredients: [{ foodId: 'taco-383', grams: 130, scalable: true }, { foodId: 'taco-129', grams: 100, scalable: true }, { foodId: 'taco-157', grams: 60, scalable: false }, { foodId: 'taco-107', grams: 20, scalable: false }, { foodId: 'taco-78', grams: 30, scalable: false }],
    howTo: 'Prefira picanha sem a capa de gordura, mandioca cozida e vinagrete. Sem proibições: ajuste a porção.' },
  { id: 't-sanduiche-frango', title: 'Sanduíche de frango com salada', slots: ['lanche-tarde', 'jantar', 'cafe', 'pre-treino'], tags: ['preferido', 'rapido', 'proteico'],
    ingredients: [{ foodId: 'taco-53', grams: 50, scalable: true, label: '1 pão francês' }, { foodId: 'taco-408', grams: 80, scalable: true }, { foodId: 'taco-468', grams: 15, scalable: false, label: '½ colher de sopa' }, { foodId: 'taco-78', grams: 20, scalable: false }, { foodId: 'taco-157', grams: 30, scalable: false }],
    howTo: 'Frango cozido desfiado com requeijão, alface e tomate.' },
  { id: 't-peixe-batata', title: 'Peixe assado + batata + legumes', slots: ['almoco', 'jantar'], tags: ['proteico', 'volume'],
    ingredients: [{ foodId: 'taco-301', grams: 140, scalable: true }, { foodId: 'taco-91', grams: 180, scalable: true }, { foodId: 'taco-100', grams: 80, scalable: false }, { foodId: 'taco-260', grams: 5, scalable: false }],
    howTo: 'Merluza assada com azeite, batata cozida e brócolis.' },
  { id: 't-omelete', title: 'Omelete de legumes + arroz e feijão', slots: ['jantar', 'almoco'], tags: ['economico', 'proteico', 'volume'],
    ingredients: [{ foodId: 'taco-489', grams: 150, scalable: true, label: '3 ovos' }, { foodId: 'taco-157', grams: 50, scalable: false }, { foodId: 'taco-107', grams: 20, scalable: false }, { foodId: 'taco-3', grams: 90, scalable: true }, { foodId: 'taco-561', grams: 100, scalable: true }],
    howTo: 'Opção barata para quando “o que houver” no jantar não tiver proteína.' },
  { id: 't-fruta-castanha', title: 'Fruta + castanha-do-pará', slots: ['lanche-manha', 'lanche-tarde'], tags: ['rapido', 'doce'],
    ingredients: [{ foodId: 'taco-182', grams: 75, scalable: false }, { foodId: 'taco-589', grams: 8, scalable: false, label: '2 unidades' }],
    howTo: 'Lanche de bolso, não precisa de geladeira.' },
  { id: 't-pao-queijo-cafe', title: 'Salgado de forno + fruta (sem culpa)', slots: ['cafe', 'lanche-manha', 'lanche-tarde'], tags: ['economico'],
    ingredients: [{ foodId: 'taco-389', grams: 55, scalable: false, label: '1 empada assada' }, { foodId: 'taco-222', grams: 150, scalable: false }],
    howTo: 'Salgado faz parte da rotina: combine com fruta e mantenha a proteína nas próximas refeições.' },
];

export function templateNutrients(t: MealTemplate, foods: Map<string, Food>, scale = 1): { items: { food: Food; grams: number; label?: string }[]; total: Nutrients; missing: string[] } {
  const items: { food: Food; grams: number; label?: string }[] = [];
  const missing: string[] = [];
  for (const ing of t.ingredients) {
    const food = foods.get(ing.foodId);
    if (!food) {
      missing.push(ing.foodId);
      continue;
    }
    const grams = ing.scalable ? practicalGrams(ing.grams * scale) : ing.grams;
    items.push({ food, grams, label: ing.scalable && scale !== 1 ? undefined : ing.label });
  }
  const total = sumNutrients(items.map((i) => nutrientsFor(i.food, i.grams)));
  return { items, total, missing };
}

export interface SuggestionContext {
  slot: MealSlot;
  targetKcal: number;
  remainingProtein: number;
  hunger: number | null; // 0–10
  sweetCraving: number | null;
  minutesToWorkout: number | null; // positivo = treino daqui a X min
  pantry: PantryItem[];
  preferences: string[];
  frequentFoodIds: Map<string, number>;
  recentTemplateIds?: string[];
}

export interface Suggestion {
  template: MealTemplate;
  scale: number;
  items: { food: Food; grams: number; label?: string }[];
  total: Nutrients;
  reasons: string[];
  score: number;
  pantryCoverage: number;
}

function pantryHas(pantry: PantryItem[], food: Food): boolean {
  const name = normalize(food.name).split(' ')[0];
  return pantry.some((p) => p.qty > 0 && (p.foodId === food.id || normalize(p.name).includes(name)));
}

/** "O que posso comer agora?" — determinístico e explicável. */
export function suggestMeals(ctx: SuggestionContext, foods: Map<string, Food>, limit = 3): Suggestion[] {
  const out: Suggestion[] = [];
  for (const t of TEMPLATES) {
    const slotOk = t.slots.includes(ctx.slot) || (ctx.slot === 'pos-treino' && t.tags.includes('proteico')) || (ctx.slot === 'ceia' && t.slots.includes('lanche-tarde'));
    if (!slotOk) continue;
    const base = templateNutrients(t, foods);
    if (base.missing.length || base.total.kcal <= 0) continue;
    const target = Math.max(ctx.targetKcal, 150);
    const scale = Math.min(1.6, Math.max(0.6, target / base.total.kcal));
    const { items, total } = templateNutrients(t, foods, scale);
    const reasons: string[] = [];
    let score = 50 - Math.abs(total.kcal - target) / 15;

    const coverage = items.filter((i) => pantryHas(ctx.pantry, i.food)).length / items.length;
    if (ctx.pantry.length) {
      score += coverage * 25;
      if (coverage >= 0.6) reasons.push('usa ingredientes da despensa');
    }
    if (ctx.remainingProtein > 25 && total.protein >= 20) {
      score += 15;
      reasons.push(`${round(total.protein)} g de proteína`);
    }
    if ((ctx.hunger ?? 0) >= 7 && t.tags.includes('volume')) {
      score += 12;
      reasons.push('mais volume e fibras para a fome');
    }
    if ((ctx.sweetCraving ?? 0) >= 6 && t.tags.includes('doce')) {
      score += 10;
      reasons.push('opção adocicada para a vontade de doce');
    }
    if (ctx.minutesToWorkout != null && ctx.minutesToWorkout > 30 && ctx.minutesToWorkout < 180 && t.tags.includes('pre-treino')) {
      score += 14;
      reasons.push('boa antes do treino (carboidrato + proteína, pouca gordura)');
    }
    if (t.tags.includes('preferido') || ctx.preferences.some((p) => normalize(t.title).includes(normalize(p).split(' ')[0]))) {
      score += 8;
      reasons.push('está entre suas preferências');
    }
    const freq = items.reduce((a, i) => a + (ctx.frequentFoodIds.get(i.food.id) ?? 0), 0);
    if (freq > 0) {
      score += Math.min(10, freq);
      reasons.push('alimentos que você costuma comer');
    }
    if (ctx.recentTemplateIds?.includes(t.id)) score -= 6; // variedade
    out.push({ template: t, scale, items, total, reasons, score, pantryCoverage: coverage });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, limit);
}

export interface PlannedMeal {
  slot: MealSlot;
  label: string;
  time: string;
  suggestion: Suggestion | null;
}

/** Cardápio de um dia, distribuindo a meta de calorias pelas refeições ativas. */
export function planDay(
  slots: MealSlotConfig[],
  goalKcal: number,
  goalProtein: number,
  foods: Map<string, Food>,
  base: Omit<SuggestionContext, 'slot' | 'targetKcal' | 'remainingProtein'>,
  dayIndex = 0,
): PlannedMeal[] {
  const active = slots.filter((s) => s.enabled && s.share > 0);
  const shareSum = active.reduce((a, s) => a + s.share, 0) || 1;
  const used: string[] = [...(base.recentTemplateIds ?? [])];
  return active.map((s) => {
    const options = suggestMeals({ ...base, slot: s.slot, targetKcal: (goalKcal * s.share) / shareSum, remainingProtein: goalProtein, recentTemplateIds: used }, foods, 4);
    const pick = options.length ? options[dayIndex % Math.min(options.length, 3)] : null;
    if (pick) used.push(pick.template.id);
    return { slot: s.slot, label: s.label, time: s.time, suggestion: pick };
  });
}

export function planWeek(
  slots: MealSlotConfig[],
  goalKcal: number,
  goalProtein: number,
  foods: Map<string, Food>,
  base: Omit<SuggestionContext, 'slot' | 'targetKcal' | 'remainingProtein'>,
): PlannedMeal[][] {
  const week: PlannedMeal[][] = [];
  let recent: string[] = [];
  for (let d = 0; d < 7; d++) {
    const day = planDay(slots, goalKcal, goalProtein, foods, { ...base, recentTemplateIds: recent }, d);
    recent = day.map((m) => m.suggestion?.template.id).filter(Boolean) as string[];
    week.push(day);
  }
  return week;
}

// ---------- Receitas originais ----------
export const BUILTIN_RECIPES: Recipe[] = [
  {
    id: 'r-frango-xadrez', name: 'Frango xadrez caseiro', builtin: true, servings: 3, prepMinutes: 30, marmita: true, economic: true,
    tags: ['frango', 'preferido', 'marmita'],
    ingredients: [
      { foodId: 'taco-409', name: 'Peito de frango cru em cubos', grams: 500 },
      { foodId: 'taco-144', name: 'Pimentão verde', grams: 80 },
      { foodId: 'taco-145', name: 'Pimentão vermelho', grams: 80 },
      { foodId: 'taco-107', name: 'Cebola', grams: 100 },
      { foodId: 'taco-272', name: 'Óleo de soja', grams: 10 },
      { foodId: 'taco-558', name: 'Amendoim torrado (opcional)', grams: 20 },
    ],
    steps: [
      'Corte o frango em cubos e tempere com alho, shoyu (pouco — tem bastante sódio) e pimenta.',
      'Doure o frango em panela quente com o óleo, em porções, sem amontoar.',
      'Junte cebola e pimentões em cubos e refogue 3–4 min (devem ficar crocantes).',
      'Engrosse com 1 colher de chá de amido dissolvida em ½ xícara de água. Finalize com amendoim.',
      'Divida em 3 marmitas; sirva com arroz. Geladeira até 3 dias.',
    ],
  },
  {
    id: 'r-ragu', name: 'Ragu de carne moída', builtin: true, servings: 4, prepMinutes: 35, marmita: true, economic: true,
    tags: ['carne', 'preferido', 'marmita'],
    ingredients: [
      { foodId: 'taco-327', name: 'Carne moída (acém) crua', grams: 500 },
      { foodId: 'taco-159', name: 'Molho de tomate', grams: 340 },
      { foodId: 'taco-107', name: 'Cebola', grams: 100 },
      { foodId: 'taco-110', name: 'Cenoura ralada', grams: 120 },
      { foodId: 'taco-260', name: 'Azeite', grams: 8 },
    ],
    steps: [
      'Refogue cebola no azeite, junte a carne e cozinhe até perder a cor, soltando bem.',
      'Adicione a cenoura ralada (mais volume e fibras) e o molho de tomate.',
      'Cozinhe em fogo baixo 20 min, acertando sal e ervas.',
      'Sirva com macarrão (pese cru: 60–90 g por porção) ou arroz.',
    ],
  },
  {
    id: 'r-empanado', name: 'Frango empanado de forno/airfryer', builtin: true, servings: 4, prepMinutes: 35, marmita: true,
    tags: ['frango', 'preferido'],
    ingredients: [
      { foodId: 'taco-409', name: 'Filé de peito de frango cru', grams: 600 },
      { foodId: 'taco-489', name: 'Ovo', grams: 50 },
      { foodId: 'taco-34', name: 'Farinha de rosca', grams: 60 },
    ],
    steps: [
      'Abra os filés finos e tempere com sal, alho e limão.',
      'Passe no ovo batido e depois na farinha de rosca (pode misturar aveia).',
      'Asse a 200 °C por 20–25 min virando na metade (airfryer: 15–18 min).',
      'Valores calculados pelos ingredientes crus; peso final varia com o forno (estimativa).',
    ],
  },
  {
    id: 'r-overnight', name: 'Aveia de geladeira (overnight oats)', builtin: true, servings: 1, prepMinutes: 5, economic: true,
    tags: ['cafe', 'doce', 'rapido'],
    ingredients: [
      { foodId: 'taco-7', name: 'Aveia em flocos', grams: 40 },
      { foodId: 'taco-448', name: 'Iogurte natural', grams: 170 },
      { foodId: 'taco-182', name: 'Banana prata', grams: 75 },
    ],
    steps: ['Misture aveia e iogurte num pote, cubra com banana em rodelas e canela.', 'Deixe na geladeira de um dia para o outro.'],
  },
  {
    id: 'r-marmita-semana', name: 'Kit marmitas da semana (5 dias)', builtin: true, servings: 5, prepMinutes: 90, marmita: true, economic: true,
    tags: ['marmita', 'planejamento'],
    ingredients: [
      { foodId: 'taco-4', name: 'Arroz tipo 1 cru', grams: 300 },
      { foodId: 'taco-562', name: 'Feijão carioca cru', grams: 250 },
      { foodId: 'taco-409', name: 'Peito de frango cru', grams: 700 },
      { foodId: 'taco-110', name: 'Cenoura', grams: 300 },
      { foodId: 'taco-101', name: 'Brócolis', grams: 300 },
    ],
    steps: [
      'Domingo: cozinhe arroz e feijão (feijão pode ser feito na panela de pressão).',
      'Grelhe ou asse o frango temperado; cozinhe os legumes no vapor por 5–7 min.',
      'Divida em 5 potes, deixe esfriar e guarde na geladeira (3 dias) e no freezer (demais).',
      'Peso cru → cozido muda com a água absorvida; para registrar, pese a porção pronta e use o item “cozido”.',
    ],
  },
  {
    id: 'r-sanduiche', name: 'Sanduíche natural de frango', builtin: true, servings: 2, prepMinutes: 10, economic: true,
    tags: ['sanduiche', 'preferido', 'rapido'],
    ingredients: [
      { foodId: 'taco-52', name: 'Pão de forma integral', grams: 100 },
      { foodId: 'taco-408', name: 'Frango cozido desfiado', grams: 140 },
      { foodId: 'taco-468', name: 'Requeijão cremoso', grams: 30 },
      { foodId: 'taco-110', name: 'Cenoura ralada', grams: 60 },
      { foodId: 'taco-78', name: 'Alface', grams: 20 },
    ],
    steps: ['Misture frango, requeijão e cenoura.', 'Monte com alface. Leve em pote fechado; consuma no mesmo dia.'],
  },
];

export function recipeNutrients(recipe: Recipe, foods: Map<string, Food>): { total: Nutrients; perServing: Nutrients; missing: string[] } {
  const missing: string[] = [];
  const parts = recipe.ingredients.map((i) => {
    const f = foods.get(i.foodId);
    if (!f) {
      missing.push(i.name);
      return { kcal: 0 };
    }
    return nutrientsFor(f, i.grams);
  });
  const total = sumNutrients(parts);
  const k = 1 / Math.max(1, recipe.servings);
  return {
    total,
    perServing: { kcal: round(total.kcal * k), protein: round(total.protein * k, 1), fat: round(total.fat * k, 1), carbs: round(total.carbs * k, 1), fiber: round(total.fiber * k, 1) },
    missing,
  };
}

/** Substituições equivalentes de alimentos (mesmo grupo, calorias aproximadas). */
export function foodSubstitutes(food: Food, foods: Food[], limit = 5): { food: Food; grams: number }[] {
  if (!food.kcal) return [];
  const group = food.category;
  return foods
    .filter((f) => f.id !== food.id && f.category === group && f.kcal && f.kcal > 0 && f.protein != null)
    .map((f) => {
      const grams = practicalGrams((100 * food.kcal!) / f.kcal!);
      const proteinDiff = Math.abs((f.protein! * grams) / 100 - (food.protein ?? 0));
      return { food: f, grams, proteinDiff };
    })
    .filter((x) => x.grams <= 400)
    .sort((a, b) => a.proteinDiff - b.proteinDiff)
    .slice(0, limit)
    .map(({ food: f, grams }) => ({ food: f, grams }));
}
