import type { LogEntry } from '../core/types';

/**
 * Diagnóstico local. Registra apenas CÓDIGOS de evento e mensagens técnicas genéricas —
 * nunca valores de saúde, alimentos, pesos, nomes de medicamentos ou texto livre do usuário.
 */
const buffer: LogEntry[] = [];
let sink: ((e: LogEntry) => void) | null = null;

export function setLogSink(fn: (e: LogEntry) => void) {
  sink = fn;
  for (const e of buffer.splice(0)) fn(e);
}

const SENSITIVE = /\d{2,}[.,]?\d*\s*(kg|kcal|ml|g\b)|concerta|mirtazapina|peso|senha|pin/i;

export function log(level: LogEntry['level'], code: string, detail?: string) {
  const safe = detail && !SENSITIVE.test(detail) ? detail.slice(0, 200) : detail ? '[omitido]' : undefined;
  const e: LogEntry = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, ts: Date.now(), level, code, detail: safe };
  if (level === 'error') console.error(`[FORGE] ${code}`, safe ?? '');
  if (sink) sink(e);
  else buffer.push(e);
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
