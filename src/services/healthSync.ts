import type { Repo } from '../data/repo';
import { aggregateDaily, RecordLineParser, validateShortcutPayload, type DailyHealth, type ShortcutPayload } from '../core/health';
import type { ISODate } from '../core/types';
import { log } from '../data/log';

/**
 * Sincronização com o app Saúde para a versão PWA (sem HealthKit):
 *  - "caixa de entrada": payloads recebidos do Atalho do iOS via URL (#/importar?d=...)
 *  - arquivo export.zip / export.xml do app Saúde
 * Tudo é deduplicado por chave e processado localmente.
 */

export async function queueShortcutPayload(repo: Repo, raw: unknown): Promise<{ ok: boolean; error?: string }> {
  const v = validateShortcutPayload(raw);
  if (!v.ok) return { ok: false, error: v.error };
  const inbox = ((await repo.db.get<{ id: string; value: ShortcutPayload[] }>('kv', 'health-inbox'))?.value ?? []).concat(v.data);
  await repo.db.put('kv', { id: 'health-inbox', value: inbox.slice(-20) });
  return { ok: true };
}

export async function processHealthInbox(repo: Repo): Promise<{ imported: number; dates: ISODate[]; message: string }> {
  const inbox = (await repo.db.get<{ id: string; value: ShortcutPayload[] }>('kv', 'health-inbox'))?.value ?? [];
  if (!inbox.length) {
    const s = await repo.settings();
    return { imported: 0, dates: [], message: s.lastHealthSync ? 'Nada novo do Atalho/Saúde.' : 'Nenhuma sincronização configurada (veja Perfil > Apple Saúde).' };
  }
  let imported = 0;
  const dates = new Set<ISODate>();
  for (const p of inbox) {
    const days = new Map<ISODate, DailyHealth>();
    const day = (d: ISODate) => days.get(d) ?? days.set(d, { date: d, weights: [] }).get(d)!;
    for (const [d, v] of Object.entries(p.steps ?? {})) day(d).steps = v;
    for (const [d, v] of Object.entries(p.distanceM ?? {})) day(d).distanceM = v;
    for (const [d, v] of Object.entries(p.activeKcal ?? {})) day(d).activeKcal = v;
    for (const [d, v] of Object.entries(p.sleep ?? {})) day(d).sleepHours = v;
    for (const [d, v] of Object.entries(p.water ?? {})) day(d).waterMl = v;
    for (const [d, v] of Object.entries(p.restingHr ?? {})) day(d).restingHr = v;
    for (const w of p.weight ?? []) {
      const ts = new Date(`${w.date}T${w.time ?? '07:00'}:00`).getTime();
      day(w.date).weights.push({ ts, kg: w.kg, key: `atalho|peso|${w.date}|${w.time ?? ''}|${w.kg}` });
    }
    const r = await applyDailyHealth(repo, [...days.values()], 'atalho');
    imported += r.imported;
    r.dates.forEach((d) => dates.add(d));
  }
  await repo.db.put('kv', { id: 'health-inbox', value: [] });
  log('info', 'health.inbox.processed');
  return { imported, dates: [...dates], message: `${imported} dado(s) do Saúde importado(s) via Atalho.` };
}

/**
 * Aplica agregados diários. Totais diários (passos, distância, energia, sono, água)
 * SUBSTITUEM o valor da mesma origem naquele dia (idempotente — reimportar não duplica).
 */
export async function applyDailyHealth(repo: Repo, days: DailyHealth[], source: 'apple-saude' | 'atalho'): Promise<{ imported: number; dates: ISODate[] }> {
  let imported = 0;
  const dates: ISODate[] = [];
  for (const d of days) {
    let touched = false;
    if (d.steps != null || d.distanceM != null || d.activeKcal != null || d.restingKcal != null || d.restingHr != null) {
      await repo.setActivity(d.date, { steps: d.steps, distanceM: d.distanceM, activeKcal: d.activeKcal, restingKcal: d.restingKcal, restingHr: d.restingHr }, source);
      touched = true;
    }
    if (d.sleepHours != null && d.sleepHours > 0) {
      await repo.addSleep({ id: `sl-${d.date}-${source}`, date: d.date, hours: Math.min(16, d.sleepHours), source });
      touched = true;
    }
    if (d.waterMl != null && d.waterMl > 0) {
      const key = `water|${source}|${d.date}`;
      const existing = await repo.db.get<any>('water', `wa-${key}`);
      if (!existing || existing.ml !== Math.round(d.waterMl)) {
        await repo.addWater(Math.min(5000, d.waterMl), d.date, source, new Date(`${d.date}T12:00:00`).getTime(), key);
        touched = true;
      }
    }
    for (const w of d.weights) {
      if (await repo.seenSync(w.key)) continue;
      await repo.addWeight(w.kg, d.date, source, w.ts, w.key.replace(/[^\w|.-]/g, '').slice(0, 80));
      await repo.markSync([{ key: w.key, kind: 'peso' }]);
      touched = true;
    }
    if (touched) {
      imported++;
      dates.push(d.date);
    }
  }
  return { imported, dates };
}

// ---------------------------------------------------------------- leitura de export.zip (sem dependências)
interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localOffset: number;
}

async function readZipEntries(file: Blob): Promise<ZipEntry[]> {
  const tailSize = Math.min(file.size, 66_000);
  const tail = new DataView(await file.slice(file.size - tailSize).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Arquivo ZIP inválido.');
  let cdSize = tail.getUint32(eocd + 12, true);
  let cdOffset = tail.getUint32(eocd + 16, true);
  let entries = tail.getUint16(eocd + 10, true);
  if (cdOffset === 0xffffffff || entries === 0xffff) {
    // ZIP64
    const loc = eocd - 20;
    if (tail.getUint32(loc, true) !== 0x07064b50) throw new Error('ZIP64 não suportado neste arquivo.');
    const z64 = Number(tail.getBigUint64(loc + 8, true));
    const rec = new DataView(await file.slice(z64, z64 + 56).arrayBuffer());
    entries = Number(rec.getBigUint64(32, true));
    cdSize = Number(rec.getBigUint64(40, true));
    cdOffset = Number(rec.getBigUint64(48, true));
  }
  const cd = new DataView(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const out: ZipEntry[] = [];
  let p = 0;
  const dec = new TextDecoder();
  for (let i = 0; i < entries && p < cd.byteLength; i++) {
    if (cd.getUint32(p, true) !== 0x02014b50) break;
    const method = cd.getUint16(p + 10, true);
    let compressedSize = cd.getUint32(p + 20, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    let localOffset = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    // extra ZIP64
    let e = p + 46 + nameLen;
    const eEnd = e + extraLen;
    while (e + 4 <= eEnd) {
      const id = cd.getUint16(e, true);
      const sz = cd.getUint16(e + 2, true);
      if (id === 0x0001) {
        let q = e + 4;
        if (cd.getUint32(p + 24, true) === 0xffffffff) q += 8;
        if (compressedSize === 0xffffffff) { compressedSize = Number(cd.getBigUint64(q, true)); q += 8; }
        if (localOffset === 0xffffffff) localOffset = Number(cd.getBigUint64(q, true));
      }
      e += 4 + sz;
    }
    out.push({ name, method, compressedSize, localOffset });
    p = eEnd + commentLen;
  }
  return out;
}

async function entryStream(file: Blob, entry: ZipEntry): Promise<ReadableStream<Uint8Array>> {
  const head = new DataView(await file.slice(entry.localOffset, entry.localOffset + 30).arrayBuffer());
  const start = entry.localOffset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const raw = file.slice(start, start + entry.compressedSize).stream();
  if (entry.method === 0) return raw;
  if (entry.method !== 8) throw new Error('Compressão do ZIP não suportada.');
  if (typeof DecompressionStream === 'undefined') throw new Error('Seu navegador não suporta descompactação. Extraia o export.xml e selecione-o.');
  return raw.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
}

export async function importHealthExport(repo: Repo, file: File, opts: { sinceDays?: number; onProgress?: (pct: number) => void } = {}): Promise<{ imported: number; records: number; dates: ISODate[] }> {
  let stream: ReadableStream<Uint8Array>;
  let total = file.size;
  if (/\.zip$/i.test(file.name) || file.type === 'application/zip') {
    const entries = await readZipEntries(file);
    const xml = entries.find((e) => /(^|\/)export\.xml$/.test(e.name));
    if (!xml) throw new Error('export.xml não encontrado no ZIP. Use o arquivo gerado pelo app Saúde.');
    stream = await entryStream(file, xml);
    total = xml.compressedSize;
  } else stream = file.stream();
  const since = opts.sinceDays ? Date.now() - opts.sinceDays * 86_400_000 : undefined;
  const parser = new RecordLineParser(since);
  const reader = stream.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>).getReader();
  let read = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    parser.push(value);
    read += value.length;
    opts.onProgress?.(Math.min(0.99, read / (total * (total === file.size ? 1 : 8))));
  }
  parser.end();
  const days = aggregateDaily(parser.records);
  const r = await applyDailyHealth(repo, days, 'apple-saude');
  await repo.saveSettings({ lastHealthSync: Date.now() });
  opts.onProgress?.(1);
  log('info', 'health.export.imported');
  return { imported: r.imported, records: parser.records.length, dates: r.dates };
}
