import type { MealEntry, MemoryItem } from './types';
import { hhmmToMinutes, minutesToHHMM, timeOf } from './dates';

/** Atualiza a memória local a partir de um registro de refeição. Sem inferir diagnósticos. */
export function learnFromMeal(items: MemoryItem[], entry: MealEntry): MemoryItem[] {
  const now = Date.now();
  const out: MemoryItem[] = [];
  const upsert = (kind: MemoryItem['kind'], key: string, label: string, data?: Record<string, unknown>) => {
    const id = `${kind}:${key}`;
    const cur = items.find((i) => i.id === id);
    if (cur && !cur.enabled) return; // usuário desativou este item
    out.push({ id, kind, key, label, count: (cur?.count ?? 0) + 1, lastSeen: now, data: { ...(cur?.data ?? {}), ...data }, enabled: true, createdAt: cur?.createdAt ?? now, updatedAt: now });
  };
  upsert('alimento', entry.foodId, entry.foodName, { lastGrams: entry.grams, slot: entry.slot });
  const t = hhmmToMinutes(timeOf(entry.ts));
  const prev = items.find((i) => i.id === `horario:${entry.slot}`);
  const prevAvg = typeof prev?.data?.avgMin === 'number' ? (prev.data.avgMin as number) : t;
  const n = prev?.count ?? 0;
  const avg = Math.round((prevAvg * n + t) / (n + 1));
  upsert('horario', entry.slot, `Horário habitual: ${entry.slot}`, { avgMin: avg, avg: minutesToHHMM(avg) });
  return out;
}

export function learnSubstitution(items: MemoryItem[], from: string, to: string): MemoryItem | null {
  const id = `substituicao:${from}->${to}`;
  const cur = items.find((i) => i.id === id);
  if (cur && !cur.enabled) return null;
  const now = Date.now();
  return { id, kind: 'substituicao', key: `${from}->${to}`, label: `${from} → ${to}`, count: (cur?.count ?? 0) + 1, lastSeen: now, enabled: true, createdAt: cur?.createdAt ?? now, updatedAt: now };
}

export function frequentFoods(items: MemoryItem[], limit = 12): Map<string, number> {
  return new Map(
    items.filter((i) => i.kind === 'alimento' && i.enabled).sort((a, b) => b.count - a.count).slice(0, limit).map((i) => [i.key, i.count]),
  );
}

export function usualTime(items: MemoryItem[], slot: string): string | null {
  const m = items.find((i) => i.id === `horario:${slot}` && i.enabled);
  return (m?.data?.avg as string) ?? null;
}

/** Padrões simples observados (descritivos, nunca diagnósticos). */
export function observedPatterns(hunger: { ts: number; hunger: number; sweetCraving?: number }[]): string[] {
  if (hunger.length < 5) return [];
  const out: string[] = [];
  const byPeriod = { manha: [] as number[], tarde: [] as number[], noite: [] as number[] };
  const sweet = { manha: [] as number[], tarde: [] as number[], noite: [] as number[] };
  for (const h of hunger) {
    const hr = new Date(h.ts).getHours();
    const k = hr < 12 ? 'manha' : hr < 18 ? 'tarde' : 'noite';
    byPeriod[k].push(h.hunger);
    if (h.sweetCraving != null) sweet[k].push(h.sweetCraving);
  }
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const label = { manha: 'manhã', tarde: 'tarde', noite: 'noite' } as const;
  const worst = (Object.keys(byPeriod) as (keyof typeof byPeriod)[]).filter((k) => byPeriod[k].length >= 2).sort((a, b) => avg(byPeriod[b]) - avg(byPeriod[a]))[0];
  if (worst && avg(byPeriod[worst]) >= 6) out.push(`Sua fome registrada costuma ser maior à ${label[worst]} (média ${avg(byPeriod[worst]).toFixed(1)}/10).`);
  const sw = (Object.keys(sweet) as (keyof typeof sweet)[]).filter((k) => sweet[k].length >= 2).sort((a, b) => avg(sweet[b]) - avg(sweet[a]))[0];
  if (sw && avg(sweet[sw]) >= 6) out.push(`A vontade de doce aparece mais à ${label[sw]} — planejar uma fruta ou iogurte nesse horário pode ajudar.`);
  return out;
}
