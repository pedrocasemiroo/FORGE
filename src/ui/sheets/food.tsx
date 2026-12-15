import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Food, MealSlot, Recipe } from '../../core/types';
import { searchFoods, isValidEAN } from '../../core/foods';
import { fmt, nutrientsFor, gramsFromMeasure, validateFoodEnergy, round } from '../../core/units';
import { SLOT_LABEL } from '../../core/defaults';
import { frequentFoods } from '../../core/memory';
import { recipeNutrients, suggestMeals, foodSubstitutes, type Suggestion } from '../../core/mealplan';
import { hhmmToMinutes, nowMinutes, today } from '../../core/dates';
import { useServices, useQuery, act, openSheet, toast } from '../state';
import { Button, Empty, Field, Icon, Loading, NumberInput, Segmented, Row, Tag } from '../components';
import { offByBarcode, offSearch } from '../../services/online';
import { compressImage } from '../../services/device';
import { uid } from '../../data/uid';
import type { MemoryItem } from '../../core/types';

function currentSlot(slots: { slot: MealSlot; time: string; enabled: boolean }[]): MealSlot {
  const now = nowMinutes();
  const enabled = slots.filter((s) => s.enabled);
  let best = enabled[0]?.slot ?? 'cafe';
  let diff = Infinity;
  for (const s of enabled) {
    const d = Math.abs(hhmmToMinutes(s.time) - now);
    if (d < diff) { diff = d; best = s.slot; }
  }
  return best;
}

export function openAddFood(opts: { date?: string; slot?: MealSlot; initialQuery?: string; initialGrams?: number } = {}) {
  openSheet({ id: 'add-food', title: 'Adicionar alimento', render: (close) => <AddFood {...opts} close={close} /> });
}

function AddFood({ date = today(), slot: slotIn, initialQuery = '', initialGrams, close }: { date?: string; slot?: MealSlot; initialQuery?: string; initialGrams?: number; close: () => void }) {
  const { repo } = useServices();
  const settings = useQuery(() => repo.settings());
  const memory = useQuery(() => repo.db.getAll<MemoryItem>('memory'));
  const [tab, setTab] = useState<'buscar' | 'codigo' | 'foto' | 'manual' | 'receitas'>('buscar');
  const [q, setQ] = useState(initialQuery);
  const [picked, setPicked] = useState<Food | null>(null);
  const [slot, setSlot] = useState<MealSlot | null>(slotIn ?? null);
  const [photoId, setPhotoId] = useState<string | undefined>();
  const [onlineResults, setOnlineResults] = useState<Food[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!slot && settings.data) setSlot(currentSlot(settings.data.mealSlots));
  }, [settings.data]);

  const freq = useMemo(() => frequentFoods(memory.data ?? [], 30), [memory.data]);
  const favorites = useMemo(() => new Set(repo.allFoods().filter((f) => f.favorite).map((f) => f.id)), [repo, memory.data]);
  const results = useMemo(() => (q.trim().length >= 2 ? searchFoods(repo.allFoods(), q, { favorites, frequency: freq, limit: 40 }) : []), [q, freq, favorites]);
  const recents = useMemo(() => [...freq.keys()].map((id) => repo.foodMap.get(id)).filter(Boolean).slice(0, 12) as Food[], [freq]);
  const favList = useMemo(() => repo.allFoods().filter((f) => f.favorite).slice(0, 20), [favorites]);

  if (picked && slot) return <PortionPicker food={picked} date={date} slot={slot} initialGrams={initialGrams} photoId={photoId} onBack={() => setPicked(null)} close={close} />;

  return (
    <div class="col">
      {settings.data && (
        <Field label="Refeição">
          <select class="input" value={slot ?? ''} onChange={(e) => setSlot((e.target as HTMLSelectElement).value as MealSlot)} aria-label="Refeição">
            {settings.data.mealSlots.map((s) => <option value={s.slot}>{s.label} · {s.time}{s.enabled ? '' : ' (desativada)'}</option>)}
            <option value="ceia">Ceia</option>
          </select>
        </Field>
      )}
      <div class="chips" role="tablist">
        {([['buscar', '🔎 Buscar'], ['codigo', '▥ Código de barras'], ['foto', '📷 Foto'], ['manual', '✍️ Manual'], ['receitas', '🍲 Receitas']] as const).map(([k, l]) => (
          <button type="button" role="tab" aria-selected={tab === k} class={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {tab === 'buscar' && (
        <>
          <input class="input" type="search" placeholder="Ex.: arroz, frango grelhado, banana…" value={q} aria-label="Buscar alimento" autoFocus onInput={(e) => { setQ((e.target as HTMLInputElement).value); setOnlineResults(null); }} />
          {q.trim().length < 2 ? (
            <>
              {favList.length > 0 && <FoodList title="Favoritos" foods={favList} onPick={setPicked} />}
              {recents.length > 0 ? <FoodList title="Frequentes" foods={recents} onPick={setPicked} /> : <Empty icon="🥗" title="Busque na tabela TACO" text="597 alimentos brasileiros com valores verificados (NEPA/UNICAMP)." />}
            </>
          ) : (
            <>
              {results.length ? <FoodList foods={results} onPick={setPicked} /> : <Empty icon="🔍" title="Nada encontrado na base local" text="Tente outro termo, cadastre manualmente ou busque online." />}
              {settings.data?.online.openFoodFacts ? (
                <Button small busy={busy} icon="search" onClick={async () => { setBusy(true); const r = await act(() => offSearch(q)); setOnlineResults(r ?? []); setBusy(false); }}>Buscar no Open Food Facts</Button>
              ) : (
                <p class="tiny faint">Busca online (Open Food Facts) desativada — ative em Perfil › Privacidade.</p>
              )}
              {onlineResults && (onlineResults.length ? <FoodList title="Open Food Facts (colaborativo)" foods={onlineResults} onPick={async (f) => { await repo.saveCustomFood(f); setPicked(f); }} /> : <p class="small muted">Nenhum produto encontrado online.</p>)}
            </>
          )}
        </>
      )}
      {tab === 'codigo' && <BarcodeTab onFound={(f) => setPicked(f)} onlineAllowed={!!settings.data?.online.openFoodFacts} />}
      {tab === 'foto' && <PhotoTab onPhoto={setPhotoId} photoId={photoId} goSearch={(text) => { setQ(text); setTab('buscar'); }} />}
      {tab === 'manual' && <ManualFood onSaved={(f) => setPicked(f)} />}
      {tab === 'receitas' && <RecipeTab date={date} slot={slot ?? 'almoco'} close={close} />}
    </div>
  );
}

function FoodList({ foods, onPick, title }: { foods: Food[]; onPick: (f: Food) => void; title?: string }) {
  return (
    <div>
      {title && <div class="section-title" style={{ marginTop: '0.5rem' }}>{title}</div>}
      <div class="list">
        {foods.map((f) => (
          <Row
            title={<>{f.favorite && '⭐ '}{f.name}</>}
            meta={<>{f.kcal == null ? 'sem valor publicado' : `${fmt(f.kcal)} kcal · P ${fmt(f.protein, 1)} · C ${fmt(f.carbs, 1)} · G ${fmt(f.fat, 1)} /100 g`} · <SourceBadge f={f} /></>}
            onClick={() => onPick(f)}
          />
        ))}
      </div>
    </div>
  );
}

export function SourceBadge({ f }: { f: Pick<Food, 'source' | 'verified'> }) {
  if (f.source === 'TACO') return <span class="badge lime">TACO</span>;
  if (f.source === 'Open Food Facts') return <span class="badge orange">OFF · confira o rótulo</span>;
  return <span class="badge">{f.source === 'manual' ? 'Seu cadastro' : f.source}</span>;
}

function PortionPicker({ food, date, slot, close, onBack, initialGrams, photoId }: { food: Food; date: string; slot: MealSlot; close: () => void; onBack: () => void; initialGrams?: number; photoId?: string }) {
  const { repo } = useServices();
  const [mode, setMode] = useState<'g' | 'medida'>(food.measures.length && !initialGrams ? 'medida' : 'g');
  const [grams, setGrams] = useState<number | null>(initialGrams ?? 100);
  const [mi, setMi] = useState(0);
  const [qty, setQty] = useState<number | null>(1);
  const [uncertain, setUncertain] = useState(false);
  const measure = food.measures[mi];
  const g = mode === 'g' ? grams ?? 0 : measure ? gramsFromMeasure(measure, qty ?? 0) : 0;
  const n = nutrientsFor(food, g);
  const subs = useMemo(() => foodSubstitutes(food, repo.tacoFoods, 4), [food]);
  return (
    <div class="col">
      <button class="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={onBack}><Icon name="back" /> Outro alimento</button>
      <div>
        <div style={{ fontWeight: 750, fontSize: '1.1rem' }}>{food.name}</div>
        <div class="small muted">{food.category} · <SourceBadge f={food} /></div>
        {food.prep && <div class="tiny faint">Estado: {food.prep} — pese no mesmo estado (cru/cozido).</div>}
      </div>
      {food.measures.length > 0 && <Segmented options={[{ value: 'medida', label: 'Medida caseira' }, { value: 'g', label: 'Gramas (balança)' }]} value={mode} onChange={setMode} />}
      {mode === 'g' ? (
        <Field label="Quantidade (g)"><NumberInput big value={grams} onChange={setGrams} label="gramas" suffix="g" /></Field>
      ) : (
        <div class="grid2">
          <Field label="Medida">
            <select class="input" value={mi} onChange={(e) => setMi(Number((e.target as HTMLSelectElement).value))}>
              {food.measures.map((m, i) => <option value={i}>{m.n} ({fmt(m.g, 1)} g)</option>)}
            </select>
          </Field>
          <Field label="Quantidade"><NumberInput value={qty} onChange={setQty} label="quantidade" /></Field>
        </div>
      )}
      {mode === 'medida' && measure && <div class="tiny faint">Medida: {measure.d ?? measure.n} — fonte IBGE/POF 2008-2009 (aproximação; a balança é mais precisa).</div>}
      <div class="card tight">
        <div class="grid3 center">
          <div><div class="big num">{fmt(n.kcal)}</div><div class="tiny muted">kcal</div></div>
          <div><div class="big num" style={{ color: 'var(--protein)' }}>{fmt(n.protein, 1)}</div><div class="tiny muted">proteína g</div></div>
          <div><div class="big num" style={{ color: 'var(--fiber)' }}>{fmt(n.fiber, 1)}</div><div class="tiny muted">fibras g</div></div>
        </div>
        <div class="small muted center" style={{ marginTop: '0.4rem' }}>Carboidratos {fmt(n.carbs, 1)} g · Gorduras {fmt(n.fat, 1)} g · {fmt(g, 1)} g</div>
        {n.incomplete && <div class="tiny orange center">Alguns nutrientes não têm valor publicado — totais podem estar subestimados.</div>}
      </div>
      <label class="row small"><input type="checkbox" checked={uncertain} onChange={(e) => setUncertain((e.target as HTMLInputElement).checked)} /> Porção estimada (sem pesar)</label>
      <div class="row">
        <Button variant="primary" block icon="check" disabled={!(g > 0)} onClick={async () => {
          const r = await act(() => repo.addFood({ date, slot, food, grams: g, measureLabel: mode === 'medida' && measure ? `${fmt(qty ?? 0, 1)} ${measure.n}` : undefined, uncertain: uncertain || mode === 'medida', photoId }));
          if (r) {
            toast(`${food.name.split(',')[0]} adicionado · ${fmt(r.kcal)} kcal`, 'ok', { label: 'Desfazer', run: () => void repo.deleteEntry(r.id) });
            close();
          }
        }}>Adicionar em {SLOT_LABEL[slot]}</Button>
        <Button icon="star" aria-label={food.favorite ? 'Remover dos favoritos' : 'Favoritar'} onClick={() => act(() => repo.toggleFavorite(food), food.favorite ? 'Removido dos favoritos' : 'Favoritado')} />
      </div>
      {subs.length > 0 && (
        <details>
          <summary class="small muted">Substituições equivalentes em calorias</summary>
          <div class="list">{subs.map((s) => <Row title={s.food.name} meta={`${fmt(s.grams)} g ≈ mesmas calorias`} />)}</div>
        </details>
      )}
    </div>
  );
}

function BarcodeTab({ onFound, onlineAllowed }: { onFound: (f: Food) => void; onlineAllowed: boolean }) {
  const { repo } = useServices();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const hasDetector = typeof (window as any).BarcodeDetector !== 'undefined';

  const lookup = async (c: string) => {
    setMsg(null);
    if (!isValidEAN(c)) return setMsg('Código inválido (EAN-8/EAN-13/UPC).');
    const local = repo.allFoods().find((f) => f.barcode === c);
    if (local) return onFound(local);
    if (!onlineAllowed) return setMsg('Produto não está no seu cache. Ative o Open Food Facts em Perfil › Privacidade ou cadastre manualmente pelo rótulo.');
    setBusy(true);
    try {
      const f = await offByBarcode(c);
      if (!f) setMsg('Produto não encontrado no Open Food Facts. Cadastre manualmente pelo rótulo (aba Manual).');
      else {
        await repo.saveCustomFood(f);
        onFound(f);
      }
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!scanning) return;
    let stream: MediaStream | null = null;
    let stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const det = new (window as any).BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
        while (!stop) {
          const codes = await det.detect(video.current);
          if (codes.length) {
            const c = codes[0].rawValue as string;
            setCode(c);
            setScanning(false);
            void lookup(c);
            break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        setMsg('Não foi possível usar a câmera. Digite o código.');
        setScanning(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [scanning]);

  return (
    <div class="col">
      {hasDetector ? (
        scanning ? (
          <>
            <video ref={video} playsInline muted style={{ width: '100%', borderRadius: '1rem', background: '#000' }} />
            <Button onClick={() => setScanning(false)}>Cancelar leitura</Button>
          </>
        ) : (
          <Button icon="camera" onClick={() => setScanning(true)}>Ler com a câmera</Button>
        )
      ) : (
        <div class="notice">Este navegador não oferece leitura de código de barras nativa (o Safari do iPhone ainda não tem). Digite os números abaixo do código.</div>
      )}
      <Field label="Código de barras (EAN)">
        <input class="input" inputMode="numeric" value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value.replace(/\D/g, ''))} placeholder="7891234567890" />
      </Field>
      <Button variant="primary" busy={busy} disabled={code.length < 8} onClick={() => lookup(code)}>Buscar produto</Button>
      {msg && <div class="notice" role="status">{msg}</div>}
      <p class="tiny faint">Dados do Open Food Facts são colaborativos (licença ODbL) e podem conter erros: confira com o rótulo.</p>
    </div>
  );
}

/**
 * Foto assistida: não há modelo gratuito e confiável de reconhecimento de pratos brasileiros
 * que rode localmente no navegador. O FORGE guarda a foto (privada), e você identifica os
 * itens com busca guiada e informa o peso — sem inventar valores.
 */
function PhotoTab({ onPhoto, photoId, goSearch }: { onPhoto: (id: string) => void; photoId?: string; goSearch: (q: string) => void }) {
  const { repo } = useServices();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const quick = ['arroz', 'feijão', 'frango', 'carne', 'ovo', 'salada', 'macarrão', 'batata', 'pão', 'banana'];
  return (
    <div class="col">
      <div class="notice">
        <b>Reconhecimento local indisponível:</b> não existe modelo gratuito e preciso para pratos brasileiros que rode no aparelho. A foto fica salva (privada) junto à refeição e você confirma os alimentos e o peso. O FORGE nunca estima calorias “pela foto”.
      </div>
      <label class="btn primary">
        <Icon name="camera" /> {photoId ? 'Trocar foto' : 'Tirar/escolher foto'}
        <input type="file" accept="image/*" capture="environment" class="sr-only" onChange={async (e) => {
          const f = (e.target as HTMLInputElement).files?.[0];
          if (!f) return;
          setBusy(true);
          try {
            const blob = await compressImage(f);
            const id = uid('mph-');
            await repo.db.put('photos', { id, date: today(), pose: 'refeicao', blob, mime: blob.type });
            setUrl(URL.createObjectURL(blob));
            onPhoto(id);
          } catch {
            toast('Não foi possível processar a imagem.', 'err');
          } finally {
            setBusy(false);
          }
        }} />
      </label>
      {busy && <Loading rows={1} />}
      {url && <img src={url} alt="Foto da refeição" style={{ borderRadius: '1rem', maxHeight: '16rem', objectFit: 'cover' }} />}
      {photoId && (
        <>
          <div class="small muted">O que aparece no prato? Toque para buscar e informar o peso:</div>
          <div class="chips" style={{ flexWrap: 'wrap' }}>{quick.map((x) => <button class="chip" onClick={() => goSearch(x)}>{x}</button>)}</div>
        </>
      )}
    </div>
  );
}

function ManualFood({ onSaved }: { onSaved: (f: Food) => void }) {
  const { repo } = useServices();
  const [name, setName] = useState('');
  const [basis, setBasis] = useState<number | null>(100);
  const [v, setV] = useState<{ kcal: number | null; p: number | null; c: number | null; f: number | null; fib: number | null; na: number | null }>({ kcal: null, p: null, c: null, f: null, fib: null, na: null });
  const [barcode, setBarcode] = useState('');
  const [serving, setServing] = useState<number | null>(null);
  const k = basis && basis > 0 ? 100 / basis : 1;
  const warn = v.kcal != null && v.p != null && v.c != null && v.f != null ? validateFoodEnergy(v.kcal, v.p, v.c, v.f) : null;
  const valid = name.trim().length >= 2 && v.kcal != null && v.kcal >= 0 && basis != null && basis > 0;
  return (
    <div class="col">
      <div class="notice">Use os valores do rótulo (tabela nutricional). Informe a porção a que os valores se referem; o FORGE converte para 100 g.</div>
      <Field label="Nome"><input class="input" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} placeholder="Ex.: Pão de queijo congelado (marca)" /></Field>
      <div class="grid2">
        <Field label="Valores referentes a (g/ml)"><NumberInput value={basis} onChange={setBasis} label="porção" suffix="g" /></Field>
        <Field label="Calorias (kcal)"><NumberInput value={v.kcal} onChange={(x) => setV({ ...v, kcal: x })} label="kcal" /></Field>
        <Field label="Proteínas (g)"><NumberInput value={v.p} onChange={(x) => setV({ ...v, p: x })} label="proteínas" /></Field>
        <Field label="Carboidratos (g)"><NumberInput value={v.c} onChange={(x) => setV({ ...v, c: x })} label="carboidratos" /></Field>
        <Field label="Gorduras totais (g)"><NumberInput value={v.f} onChange={(x) => setV({ ...v, f: x })} label="gorduras" /></Field>
        <Field label="Fibras (g)"><NumberInput value={v.fib} onChange={(x) => setV({ ...v, fib: x })} label="fibras" /></Field>
        <Field label="Sódio (mg)"><NumberInput value={v.na} onChange={(x) => setV({ ...v, na: x })} label="sódio" /></Field>
        <Field label="Porção usual (g) — opcional"><NumberInput value={serving} onChange={setServing} label="porção usual" /></Field>
      </div>
      <Field label="Código de barras (opcional)"><input class="input" inputMode="numeric" value={barcode} onInput={(e) => setBarcode((e.target as HTMLInputElement).value.replace(/\D/g, ''))} /></Field>
      {warn && <div class="notice orange">{warn}</div>}
      <Button variant="primary" disabled={!valid} onClick={async () => {
        const conv = (x: number | null) => (x == null ? null : round(x * k, 2));
        const food: Food = {
          id: uid('food-'), name: name.trim(), category: 'Meus alimentos', source: 'manual', barcode: barcode && isValidEAN(barcode) ? barcode : undefined,
          kcal: conv(v.kcal), protein: conv(v.p), carbs: conv(v.c), fat: conv(v.f), fiber: conv(v.fib), sodium: conv(v.na),
          measures: serving ? [{ n: 'porção', g: serving, d: 'informada pelo usuário' }] : [], verified: false, license: 'Cadastro do usuário (rótulo)',
        };
        const saved = await act(() => repo.saveCustomFood(food), 'Alimento cadastrado');
        if (saved) onSaved(saved);
      }}>Salvar e usar</Button>
    </div>
  );
}

function RecipeTab({ date, slot, close }: { date: string; slot: MealSlot; close: () => void }) {
  const { repo } = useServices();
  const recipes = useQuery(() => repo.recipes());
  const [sel, setSel] = useState<Recipe | null>(null);
  const [servings, setServings] = useState<number | null>(1);
  if (recipes.loading) return <Loading />;
  if (sel) {
    const r = recipeNutrients(sel, repo.foodMap);
    const s = servings ?? 1;
    return (
      <div class="col">
        <button class="btn ghost small" style={{ alignSelf: 'flex-start' }} onClick={() => setSel(null)}><Icon name="back" /> Receitas</button>
        <div style={{ fontWeight: 750 }}>{sel.name}</div>
        <div class="small muted">Por porção: {fmt(r.perServing.kcal)} kcal · P {fmt(r.perServing.protein, 1)} g · C {fmt(r.perServing.carbs, 1)} g · G {fmt(r.perServing.fat, 1)} g · fibras {fmt(r.perServing.fiber, 1)} g ({sel.servings} porções)</div>
        <Field label="Porções consumidas"><NumberInput value={servings} onChange={setServings} label="porções" /></Field>
        <Button variant="primary" onClick={async () => {
          const ok = await act(async () => {
            for (const ing of sel.ingredients) {
              const food = repo.foodMap.get(ing.foodId);
              if (!food) continue;
              await repo.addFood({ date, slot, food, grams: round((ing.grams / sel.servings) * s, 1), measureLabel: `${sel.name} (${fmt(s, 1)} porção)`, uncertain: true });
            }
            return true;
          }, `${sel.name} registrada`);
          if (ok) close();
        }}>Registrar {fmt(s, 1)} porção</Button>
        <p class="tiny faint">Registrada como ingredientes proporcionais (valores pela TACO; rendimento real varia — marcado como estimativa).</p>
      </div>
    );
  }
  return (
    <div class="list">
      {(recipes.data ?? []).map((rc) => {
        const r = recipeNutrients(rc, repo.foodMap);
        return <Row title={rc.name} meta={`${fmt(r.perServing.kcal)} kcal · ${fmt(r.perServing.protein)} g proteína por porção`} onClick={() => setSel(rc)} />;
      })}
    </div>
  );
}

// ---------------------------------------------------------------- "O que posso comer agora?"
export function openWhatToEat() {
  openSheet({ id: 'what-eat', title: 'O que posso comer agora?', render: (close) => <WhatToEat close={close} /> });
}

function WhatToEat({ close }: { close: () => void }) {
  const { repo } = useServices();
  const data = useQuery(async () => {
    const ctx = await repo.buildContext();
    const pantry = await repo.db.getAll<any>('pantry');
    const mem = await repo.db.getAll<MemoryItem>('memory');
    const slot = (ctx.nextMeal?.slot as MealSlot) ?? currentSlot(ctx.settings.mealSlots);
    const toWorkout = ctx.workoutDay && !ctx.workoutSession ? hhmmToMinutes(ctx.settings.routine.workout) - nowMinutes() : null;
    const target = ctx.nextMeal?.kcal ?? Math.max(200, Math.min(700, ctx.remaining.kcal));
    const s = suggestMeals({
      slot, targetKcal: target, remainingProtein: ctx.remaining.protein, hunger: ctx.hunger?.hunger ?? null, sweetCraving: ctx.hunger?.sweetCraving ?? null,
      minutesToWorkout: toWorkout, pantry, preferences: ctx.profile.foodPreferences, frequentFoodIds: frequentFoods(mem),
    }, repo.foodMap, 3);
    return { ctx, slot, target, s };
  });
  if (data.loading && !data.data) return <Loading />;
  if (data.error) return <div class="notice">{data.error}</div>;
  const { ctx, slot, target, s } = data.data!;
  return (
    <div class="col">
      <div class="notice">
        Considerando o que você já comeu ({fmt(ctx.intake.kcal)} kcal, {fmt(ctx.intake.protein)} g proteína), o que falta ({fmt(Math.max(0, ctx.remaining.kcal))} kcal, {fmt(Math.max(0, ctx.remaining.protein))} g proteína)
        {ctx.hunger ? `, sua fome (${ctx.hunger.hunger}/10)` : ''}{ctx.workoutDay && !ctx.workoutSession ? `, treino às ${ctx.settings.routine.workout}` : ''} e a despensa. Alvo para {SLOT_LABEL[slot]}: ~{fmt(target)} kcal.
      </div>
      {s.length === 0 && <Empty title="Sem sugestões para este horário" text="Use a busca para registrar o que tiver disponível." />}
      {s.map((x) => <SuggestionCard sug={x} slot={slot} close={close} />)}
      <p class="tiny faint">Sugestões são opcionais: nenhuma refeição é obrigatória. Valores calculados pela TACO.</p>
    </div>
  );
}

export function SuggestionCard({ sug, slot, close, date = today() }: { sug: Suggestion; slot: MealSlot; close?: () => void; date?: string }) {
  const { repo } = useServices();
  return (
    <div class="card tight">
      <div class="row between"><b>{sug.template.title}</b><Tag kind="recomendacao" /></div>
      <div class="small muted" style={{ margin: '0.3rem 0' }}>{fmt(sug.total.kcal)} kcal · P {fmt(sug.total.protein)} g · C {fmt(sug.total.carbs)} g · G {fmt(sug.total.fat)} g · fibras {fmt(sug.total.fiber)} g</div>
      <ul class="small" style={{ margin: '0.2rem 0 0.4rem', paddingLeft: '1.1rem' }}>
        {sug.items.map((i) => <li>{i.food.name.split(',').slice(0, 2).join(',')} — {fmt(i.grams)} g{i.label ? ` (${i.label})` : ''}</li>)}
      </ul>
      {sug.reasons.length > 0 && <div class="tiny lime">✓ {sug.reasons.join(' · ')}</div>}
      <div class="tiny faint" style={{ margin: '0.3rem 0' }}>{sug.template.howTo}</div>
      {close && (
        <Button small variant="primary" icon="plus" onClick={async () => {
          const ok = await act(async () => {
            for (const i of sug.items) await repo.addFood({ date, slot, food: i.food, grams: i.grams, measureLabel: sug.template.title, source: 'ia' });
            return true;
          }, 'Refeição registrada');
          if (ok) close();
        }}>Registrar esta opção</Button>
      )}
    </div>
  );
}
