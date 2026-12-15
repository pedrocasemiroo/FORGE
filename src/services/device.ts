import type { Reminder } from '../core/reminders';
import { hhmmToMinutes, nowMinutes } from '../core/dates';

// ---------------------------------------------------------------- notificações locais
export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!notificationsSupported()) return 'denied';
  return Notification.requestPermission();
}

let timers: ReturnType<typeof setTimeout>[] = [];

/**
 * Agenda os lembretes restantes do dia ENQUANTO o app estiver aberto (limitação da web:
 * sem servidor de push não há notificação com o app fechado). Para alertas confiáveis com
 * o app fechado, o FORGE exporta um calendário .ics (alarmes nativos do iPhone).
 */
export function scheduleReminders(list: Reminder[], onFire: (r: Reminder) => void, system = true): number {
  for (const t of timers) clearTimeout(t);
  timers = [];
  const now = nowMinutes();
  for (const r of list) {
    const delta = hhmmToMinutes(r.time) - now;
    if (delta <= 0 || delta > 24 * 60) continue;
    timers.push(setTimeout(() => {
      onFire(r);
      if (system) void showSystemNotification(r.title, r.body, r.id);
    }, delta * 60_000));
  }
  return timers.length;
}

export async function showSystemNotification(title: string, body: string, tag: string): Promise<void> {
  if (!notificationsSupported() || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, tag, icon: './icons/icon-192.png', badge: './icons/icon-192.png' });
    else new Notification(title, { body, tag });
  } catch {
    /* silencioso: a notificação no app já foi exibida */
  }
}

// ---------------------------------------------------------------- voz nativa (Web Speech API)
export function speechSynthesisAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

let cachedVoice: SpeechSynthesisVoice | null = null;
export function speak(text: string, opts: { rate?: number; interrupt?: boolean } = {}): void {
  if (!speechSynthesisAvailable()) return;
  const synth = window.speechSynthesis;
  if (opts.interrupt !== false) synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'pt-BR';
  u.rate = opts.rate ?? 1;
  if (!cachedVoice) cachedVoice = synth.getVoices().find((v) => v.lang?.toLowerCase().startsWith('pt')) ?? null;
  if (cachedVoice) u.voice = cachedVoice;
  synth.speak(u);
}

type SR = { lang: string; interimResults: boolean; maxAlternatives: number; continuous: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: any) => void) | null; onerror: ((e: any) => void) | null; onend: (() => void) | null };

export function speechRecognitionAvailable(): boolean {
  return typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

/**
 * Reconhecimento de fala do próprio navegador. No Safari/iOS o processamento é feito pela
 * Apple (Siri/Ditado) conforme a política dela; o FORGE só recebe o texto transcrito.
 */
export function listen(onText: (text: string, final: boolean) => void, onError: (msg: string) => void): () => void {
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!Ctor) {
    onError('Reconhecimento de voz indisponível neste navegador. Use o teclado ou o ditado do teclado do iPhone.');
    return () => {};
  }
  const rec: SR = new Ctor();
  rec.lang = 'pt-BR';
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  rec.continuous = false;
  rec.onresult = (e: any) => {
    const res = e.results[e.results.length - 1];
    onText(res[0].transcript, res.isFinal);
  };
  rec.onerror = (e: any) => onError(e.error === 'not-allowed' ? 'Permissão de microfone negada.' : 'Não entendi. Tente novamente.');
  rec.start();
  return () => rec.abort();
}

// ---------------------------------------------------------------- tela ativa e háptica
export async function keepAwake(): Promise<() => void> {
  try {
    const lock = await (navigator as any).wakeLock?.request('screen');
    return () => void lock?.release();
  } catch {
    return () => {};
  }
}

export function haptic(pattern: number | number[] = 10): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* iOS Safari não expõe vibração na web */
  }
}

// ---------------------------------------------------------------- arquivos/compartilhamento
export function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function shareOrDownload(blob: Blob, filename: string, title: string): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], filename, { type: blob.type });
  if ((navigator as any).canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared';
    }
  }
  download(blob, filename);
  return 'downloaded';
}

export async function shareText(text: string, title: string): Promise<boolean> {
  if (navigator.share) {
    try {
      await navigator.share({ text, title });
      return true;
    } catch {
      return false;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    /* sem área de transferência */
  }
  return false;
}

/** Reduz e recomprime uma foto (privacidade e espaço): máx. 1280 px, JPEG 0,82. Remove EXIF/GPS. */
export async function compressImage(file: Blob, max = 1280, quality = 0.82): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao processar imagem'))), 'image/jpeg', quality));
}

export function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
}

export function isIOS(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
