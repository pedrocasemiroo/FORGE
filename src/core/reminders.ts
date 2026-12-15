import type { AppSettings, HHMM, ISODate, Medication, NotificationCategory, Supplement } from './types';
import { addDays, hhmmToMinutes, inWindow, minutesToHHMM, weekday } from './dates';

export interface Reminder {
  id: string;
  category: NotificationCategory;
  time: HHMM;
  title: string;
  body: string;
  critical?: boolean; // medicamentos: não silenciados pelo limite diário, mas respeitam horário silencioso só se o usuário quiser
}

/**
 * Lembretes do dia, contextuais e sem culpa. Respeita categorias, horário silencioso e limite diário.
 * Medicamentos: apenas lembrete do horário cadastrado; nunca dose ou alteração.
 */
export function dailyReminders(settings: AppSettings, date: ISODate, meds: Medication[], sups: Supplement[], ctx: { workoutToday: boolean; runToday: boolean; isSunday?: boolean } ): Reminder[] {
  const n = settings.notifications;
  const r = settings.routine;
  const out: Reminder[] = [];
  const add = (x: Reminder) => {
    if (!n.categories[x.category]) return;
    out.push(x);
  };
  for (const m of meds.filter((m) => m.active))
    for (const t of m.times)
      add({ id: `med-${m.id}-${t}`, category: 'medicamentos', time: t, title: `Lembrete: ${m.name}`, body: 'Horário cadastrado. Toque para marcar como tomado.', critical: true });
  for (const s of sups.filter((s) => s.active))
    for (const t of s.times) add({ id: `sup-${s.id}-${t}`, category: 'suplementos', time: t, title: `${s.name}`, body: `Porção cadastrada: ${s.servingG} g.` });
  for (const slot of settings.mealSlots.filter((s) => s.enabled && !s.optional))
    add({ id: `meal-${slot.slot}`, category: 'refeicoes', time: slot.time, title: slot.label, body: 'Quer ver uma sugestão com base no que falta hoje?' });
  if (ctx.workoutToday) {
    const pre = minutesToHHMM(hhmmToMinutes(r.workout) - 50);
    add({ id: 'pre-treino', category: 'treino', time: pre, title: 'Pré-treino', body: 'Um lanche leve com carboidrato e proteína ajuda no treino das ' + r.workout + '.' });
    add({ id: 'treino', category: 'treino', time: minutesToHHMM(hhmmToMinutes(r.workout) - 10), title: 'Treino em 10 min', body: 'O treino de hoje já está carregado no FORGE.' });
  }
  if (ctx.runToday) add({ id: 'corrida', category: 'treino', time: minutesToHHMM(hhmmToMinutes(r.workout) + r.workoutMinutes), title: 'Corrida leve', body: 'Sessão de caminhada/corrida do plano. Teste da fala!' });
  // Água: a cada N minutos entre acordar+40min e 2h antes de dormir
  const start = hhmmToMinutes(r.wake) + 40;
  const end = hhmmToMinutes(r.sleep) - 120;
  for (let t = start; t <= end; t += Math.max(45, n.waterIntervalMin))
    add({ id: `agua-${t}`, category: 'agua', time: minutesToHHMM(t), title: 'Água', body: 'Um copo agora te aproxima da meta. Toque para registrar 250 ml.' });
  add({ id: 'registros', category: 'registros', time: minutesToHHMM(hhmmToMinutes(r.sleep) - 75), title: 'Revisão do dia', body: 'Veja a revisão noturna e prepare o amanhã.' });
  if (ctx.isSunday ?? weekday(date) === 0) {
    add({ id: 'planejamento', category: 'planejamento', time: '10:00', title: 'Planejamento da semana', body: 'Revisão semanal, cardápio e lista de compras prontos para revisar.' });
    add({ id: 'compras', category: 'compras', time: '10:05', title: 'Lista de compras', body: 'Compartilhe a lista com a família pelo WhatsApp.' });
  }
  const quiet = (t: HHMM) => inWindow(hhmmToMinutes(t), n.quietHours.start, n.quietHours.end);
  const filtered = out.filter((x) => !quiet(x.time) || x.critical).sort((a, b) => a.time.localeCompare(b.time));
  // limite diário: mantém críticos, corta lembretes de água excedentes primeiro
  const critical = filtered.filter((x) => x.critical);
  const rest = filtered.filter((x) => !x.critical);
  const budget = Math.max(0, n.maxPerDay - critical.length);
  const nonWater = rest.filter((x) => x.category !== 'agua');
  const water = rest.filter((x) => x.category === 'agua');
  const kept = [...nonWater.slice(0, budget), ...water.slice(0, Math.max(0, budget - nonWater.length))];
  return [...critical, ...kept].sort((a, b) => a.time.localeCompare(b.time));
}

// ---------- Exportação iCalendar (.ics) para lembretes nativos do iPhone ----------
const icsEscape = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
const icsDate = (d: ISODate, t: HHMM) => `${d.replace(/-/g, '')}T${t.replace(':', '')}00`;

/**
 * Gera calendário com eventos recorrentes diários (alarme na hora). Importado no app
 * Calendário do iPhone, dispara alertas nativos mesmo com o FORGE fechado — custo zero.
 */
export function remindersToICS(reminders: Reminder[], start: ISODate, opts: { days?: number; tzid?: string } = {}): string {
  const tz = opts.tzid ?? 'America/Sao_Paulo';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const until = addDays(start, (opts.days ?? 60) - 1).replace(/-/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FORGE//Personal Performance//PT-BR', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:FORGE Lembretes'];
  for (const r of reminders) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${r.id}-${start}@forge.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=${tz}:${icsDate(start, r.time)}`,
      'DURATION:PT5M',
      `RRULE:FREQ=DAILY;UNTIL=${until}T235959`,
      `SUMMARY:${icsEscape(r.title)}`,
      `DESCRIPTION:${icsEscape(r.body)}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${icsEscape(r.title)}`,
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

function foldLine(line: string): string {
  if (line.length <= 74) return line;
  const parts: string[] = [];
  for (let i = 0; i < line.length; i += 73) parts.push((i ? ' ' : '') + line.slice(i, i + 73));
  return parts.join('\r\n');
}
