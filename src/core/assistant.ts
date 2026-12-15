import { parseNumber } from './units';

/** Normaliza mantendo decimais ("79,4" → "79.4"). */
function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[^a-z0-9. ]/g, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
import type { MealSlot } from './types';

/**
 * FORGE AI — motor determinístico offline. Interpreta comandos e perguntas em português
 * (texto ou voz) e devolve uma intenção estruturada. Nada é enviado para fora do aparelho.
 */
export type Intent =
  | { type: 'agua'; ml: number }
  | { type: 'peso'; kg: number }
  | { type: 'sono'; hours: number }
  | { type: 'fome'; value: number }
  | { type: 'energia'; value: number }
  | { type: 'estresse'; value: number }
  | { type: 'passos'; steps: number }
  | { type: 'comida'; query: string; qty: number | null; unit: 'g' | 'un' | 'medida' | null; measure?: string; slot?: MealSlot }
  | { type: 'o-que-comer' }
  | { type: 'restante'; nutrient: 'calorias' | 'proteina' | 'carboidrato' | 'gordura' | 'fibra' | 'agua' | 'tudo' }
  | { type: 'treino-hoje' }
  | { type: 'corrida'; action: 'iniciar' | 'plano' }
  | { type: 'substituir'; target: string }
  | { type: 'evolucao' }
  | { type: 'compras' }
  | { type: 'receita'; ingredient: string | null }
  | { type: 'briefing' }
  | { type: 'revisao' }
  | { type: 'medicamento'; name: string | null }
  | { type: 'recuperacao' }
  | { type: 'ajuda' }
  | { type: 'desconhecido'; text: string };

const WORD_NUMBERS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  meio: 0.5, meia: 0.5, onze: 11, doze: 12, quinze: 15, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, cem: 100,
  duzentos: 200, trezentos: 300, quatrocentos: 400, quinhentos: 500, seiscentos: 600, setecentos: 700, oitocentos: 800, mil: 1000,
};

function numberFrom(text: string): number | null {
  const m = text.match(/(\d+(?:[.,]\d+)?)/);
  if (m) return parseNumber(m[1]);
  // "quinhentos ml", "dois ovos", "um litro e meio"
  const words = text.split(' ');
  let total = 0;
  let found = false;
  for (const w of words) {
    if (w in WORD_NUMBERS) {
      found = true;
      const v = WORD_NUMBERS[w];
      total = v === 1000 ? (total || 1) * 1000 : total + v;
    }
  }
  return found ? total : null;
}

const P = '(?:(?:no|na|do|da|de|para o|pro) )?';
const SLOT_WORDS: [RegExp, MealSlot][] = [
  [new RegExp(`\\b${P}lanche da manha\\b`), 'lanche-manha'],
  [new RegExp(`\\b${P}cafe(?: da manha)?\\b`), 'cafe'],
  [new RegExp(`\\b${P}almoco\\b`), 'almoco'],
  [new RegExp(`\\b${P}(?:jantar|janta)\\b`), 'jantar'],
  [new RegExp(`\\b${P}pre ?treino\\b`), 'pre-treino'],
  [new RegExp(`\\b${P}pos ?treino\\b`), 'pos-treino'],
  [new RegExp(`\\b${P}lanche(?: da tarde)?\\b`), 'lanche-tarde'],
  [new RegExp(`\\b${P}ceia\\b`), 'ceia'],
];

export function parseIntent(raw: string): Intent {
  const t = norm(raw);
  if (!t) return { type: 'ajuda' };

  // ---- Perguntas (antes dos registros, para "quanto de agua falta" não virar registro)
  if (/o que (eu )?(posso|devo) comer|sugest|me sugere|to com fome|estou com fome|o que comer/.test(t)) return { type: 'o-que-comer' };
  if (/(quanto|quantas?|o que) (falta|resta|sobra)|falta(m)? quanto|restante|faltam/.test(t)) {
    if (/prote/.test(t)) return { type: 'restante', nutrient: 'proteina' };
    if (/carbo/.test(t)) return { type: 'restante', nutrient: 'carboidrato' };
    if (/gordura|lipid/.test(t)) return { type: 'restante', nutrient: 'gordura' };
    if (/fibra/.test(t)) return { type: 'restante', nutrient: 'fibra' };
    if (/agua/.test(t)) return { type: 'restante', nutrient: 'agua' };
    if (/calori|kcal/.test(t)) return { type: 'restante', nutrient: 'calorias' };
    return { type: 'restante', nutrient: 'tudo' };
  }
  if (/(treino|musculacao|academia) (de )?hoje|qual (e o )?treino|o que (eu )?treino/.test(t)) return { type: 'treino-hoje' };
  if (/(inicia|comeca|comecar|iniciar|bora) (a )?corr|corrida agora|iniciar corrida/.test(t)) return { type: 'corrida', action: 'iniciar' };
  if (/plano de corrida|corrida (de )?hoje|qual (a )?corrida/.test(t)) return { type: 'corrida', action: 'plano' };
  if (/substitu|trocar|troca (o|a)|no lugar de/.test(t)) {
    const target = t.replace(/.*(substituir|substituicao de|substituo|substitui|trocar|troca|no lugar de)\s*(o|a|os|as)?\s*/, '').trim();
    return { type: 'substituir', target };
  }
  if (/evolu|progresso|tendencia|como (eu )?estou|resultado/.test(t)) return { type: 'evolucao' };
  if (/lista de compra|compras|mercado/.test(t)) return { type: 'compras' };
  if (/receita/.test(t)) {
    const m = t.match(/receita(?:s)? (?:com|de) (.+)/);
    return { type: 'receita', ingredient: m ? m[1] : null };
  }
  if (/briefing|planejamento do dia|meu dia|bom dia/.test(t)) return { type: 'briefing' };
  if (/revisao (noturna|do dia)|como foi (o|meu) dia/.test(t)) return { type: 'revisao' };
  if (/recupera|cansad|dolorid|fadiga/.test(t)) return { type: 'recuperacao' };
  if (/remedio|medicamento|concerta|mirtazapina|tomei o/.test(t)) {
    const m = t.match(/(concerta|mirtazapina)/);
    return { type: 'medicamento', name: m ? m[1] : null };
  }
  if (/^(ajuda|help|comandos|o que voce faz)/.test(t)) return { type: 'ajuda' };

  // ---- Registros
  if (/\bagua\b|\bcopo\b|\bgarrafa\b|\bbebi\b/.test(t) && !/comi/.test(t)) {
    let ml: number | null = null;
    const n = numberFrom(t);
    if (/litro|\bl\b/.test(t)) ml = (n ?? 1) * 1000 + (/e meio/.test(t) && Number.isInteger(n ?? 1) ? 500 : 0);
    else if (/\bml\b|mililitro/.test(t)) ml = n;
    else if (/copo/.test(t)) ml = (n ?? 1) * 250;
    else if (/garrafa/.test(t)) ml = (n ?? 1) * 500;
    else if (n != null) ml = n >= 50 ? n : n * 250;
    if (ml && ml > 0 && ml <= 3000) return { type: 'agua', ml: Math.round(ml) };
  }
  if (/\b(peso|pesei|pesando|balanca)\b/.test(t)) {
    const n = numberFrom(t);
    if (n != null && n >= 30 && n <= 300) return { type: 'peso', kg: n };
  }
  if (/dormi|sono/.test(t)) {
    const n = numberFrom(t);
    if (n != null && n > 0 && n <= 16) return { type: 'sono', hours: n + (/e meia/.test(t) && n % 1 === 0 ? 0.5 : 0) };
  }
  if (/\bfome\b/.test(t)) {
    const n = numberFrom(t);
    if (n != null && n >= 0 && n <= 10) return { type: 'fome', value: n };
  }
  if (/energia|disposicao/.test(t)) {
    const n = numberFrom(t);
    if (n != null && n >= 0 && n <= 10) return { type: 'energia', value: n };
  }
  if (/estresse|stress|ansiedade/.test(t)) {
    const n = numberFrom(t);
    if (n != null && n >= 0 && n <= 10) return { type: 'estresse', value: n };
  }
  if (/passos/.test(t)) {
    const n = numberFrom(t.replace(/(\d)\.(\d{3})/g, '$1$2'));
    if (n != null && n > 0 && n < 100000) return { type: 'passos', steps: Math.round(n * (/\bmil\b/.test(t) && n < 100 ? 1000 : 1)) };
  }
  const food = t.match(/^(?:eu )?(?:comi|almocei|jantei|tomei|registr(?:ar|e|a)|adicion(?:ar|e|a)|lanchei)\s+(.+)$/);
  if (food) {
    let rest = food[1];
    let slot: MealSlot | undefined;
    for (const [re, s] of SLOT_WORDS) if (!slot && re.test(rest)) { slot = s; rest = rest.replace(re, ' '); }
    rest = rest.replace(/\b(no|na|de|do|da)\s*$/, '').replace(/\s+/g, ' ').trim();
    let qty: number | null = null;
    let unit: 'g' | 'un' | 'medida' | null = null;
    let measure: string | undefined;
    const g = rest.match(/(\d+(?:[.,]\d+)?)\s*(g|gr|gramas?)\b/);
    if (g) {
      qty = parseNumber(g[1]);
      unit = 'g';
      rest = rest.replace(g[0], ' ');
    } else {
      const m = rest.match(/(colher(?:es)? de sopa|colher(?:es)? de servir|concha|fatia|unidade|copo|xicara|pote|prato)s?/);
      const n = numberFrom(rest);
      if (m) {
        measure = m[1].replace(/es /, ' ').replace(/oes\b/, 'ao');
        unit = 'medida';
        qty = n ?? 1;
      } else if (n != null) {
        unit = 'un';
        qty = n;
      }
      rest = rest.replace(/\d+(?:[.,]\d+)?/, ' ');
      for (const w of Object.keys(WORD_NUMBERS)) rest = rest.replace(new RegExp(`\\b${w}\\b`), ' ');
      if (m) rest = rest.replace(new RegExp(m[0]), ' ');
    }
    const query = rest.replace(/\b(de|com|e|um|uma)\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (query) return { type: 'comida', query, qty, unit, measure, slot };
  }
  return { type: 'desconhecido', text: raw };
}

export const HELP_TEXT = [
  '“bebi 500 ml de água” ou “2 copos de água”',
  '“peso 79,4”',
  '“comi 2 ovos no café” · “almocei 150 g de frango”',
  '“o que posso comer agora?” · “quanto falta de proteína?”',
  '“qual o treino de hoje?” · “iniciar corrida”',
  '“substituir supino” · “substituir arroz”',
  '“dormi 7 horas” · “fome 8” · “energia 6”',
  '“como está minha evolução?” · “lista de compras” · “receita com frango”',
];

/** Converte palavras de quantidade para unidade de ovo etc. (gramas por unidade quando conhecida). */
export const UNIT_GRAMS_HINT: Record<string, number> = { ovo: 50, ovos: 50, banana: 75, maca: 150, pao: 50, 'pao frances': 50, tapioca: 50, iogurte: 170 };
