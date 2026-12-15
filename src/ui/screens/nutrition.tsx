import { useState } from 'preact/hooks';
import { useServices, useQuery, act, go, toast, openSheet, type Route } from '../state';
import { Bar, Button, Card, Empty, ErrorBox, Field, Header, Icon, Loading, MacroRow, NumberInput, Row, SectionTitle, Segmented, Tag, ToggleRow } from '../components';
import { openAddFood, openWhatToEat, SuggestionCard } from '../sheets/food';
import { addDays, formatLongDate, formatShortDate, today, weekdayShort, weekday } from '../../core/dates';
import { dayIntake, remaining, adaptiveMessage } from '../../core/nutrition';
import { fmt, parseNumber } from '../../core/units';
import { recipeNutrients } from '../../core/mealplan';
import { searchFoods } from '../../core/foods';
import { PANTRY_CATEGORIES, formatQty, listCost, shoppingText, whatsappUrl, categoryForFood } from '../../core/pantry';
import { uid } from '../../data/uid';
import { shareText } from '../../services/device';
import type { MealEntry, MealSlot, PantryItem, PantryUnit, Recipe, RecipeIngredient, ShoppingList } from '../../core/types';

const SUBS = [
  { value: 'diario', label: 'Diário' },
  { value: 'cardapio', label: 'Cardápio' },
  { value: 'receitas', label: 'Receitas' },
  { value: 'despensa', label: 'Despensa' },
  { value: 'compras', label: 'Compras' },
] as const;

export function NutritionScreen({ route }: { route: Route }) {
  const sub = (SUBS.find((s) => s.value === route.sub)?.value ?? 'diario') as (typeof SUBS)[number]['value'];
  return (
    <div class="screen stack">
      <Header title="Nutrição" sub="Dados TACO/IBGE · sem valores inventados" right={<Button small icon="spark" onClick={openWhatToEat}>O que comer?</Button>} />
      <nav class="chips" aria-label="Seções de nutrição">
        {SUBS.map((s) => (
          <button key={s.value} aria-current={sub === s.value ? 'page' : undefined} class={`chip ${sub === s.value ? 'on' : ''}`} onClick={() => go(`nutricao/${s.value}`)}>{s.label}</button>
        ))}
      </nav>
      {sub === 'diario' && <Diary initialDate={route.params.get('data') ?? today()} />}
      {sub === 'cardapio' && <Menu />}
      {sub === 'receitas' && <Recipes />}
      {sub === 'despensa' && <Pantry />}
      {sub === 'compras' && <Shopping />}
    </div>
  );
}

// ------------------------------------------------------------------ diário
function Diary({ initialDate }: { initialDate: string }) {
  const { repo } = useServices();
  const [date, setDate] = useState(initialDate);
  const q = useQuery(async () => {
    const [entries, goal, settings, water] = await Promise.all([repo.dayEntries(date), repo.goalFor(date), repo.settings(), repo.dayWater(date)]);
    return { entries, goal, settings, water };
  }, [date]);
  if (q.error) return <ErrorBox error={q.error} retry={q.reload} />;
  if (!q.data) return <Loading rows={4} />;
  const { entries, goal, settings, water } = q.data;
  const intake = dayIntake(entries);
  const rem = remaining(goal, intake);
  const isToday = date === today();
  const slots = settings.mealSlots.filter((s) => s.enabled || entries.some((e) => e.slot === s.slot));
  return (
    <>
      <div class="row between">
        <button class="btn icon ghost" aria-label="Dia anterior" onClick={() => setDate(addDays(date, -1))}><Icon name="back" /></button>
        <div class="center"><b>{isToday ? 'Hoje' : formatLongDate(date)}</b><div class="tiny muted">{formatShortDate(date)}</div></div>
        <button class="btn icon ghost" aria-label="Próximo dia" disabled={isToday} onClick={() => setDate(addDays(date, 1))} style={{ transform: 'rotate(180deg)' }}><Icon name="back" /></button>
      </div>
      <Card title={<h3>{fmt(intake.kcal)} / {fmt(goal.kcal)} kcal</h3>} action={<a class="small" href="#/perfil/metas">Como calculamos</a>}>
        <Bar value={intake.kcal} max={goal.kcal} color="var(--lime)" label="Calorias do dia" />
        <div class="col" style={{ gap: '0.4rem', marginTop: '0.75rem' }}>
          <MacroRow label="Proteína" value={intake.protein} goal={goal.proteinG} color="var(--lime)" />
          <MacroRow label="Carbo" value={intake.carbs} goal={goal.carbG} color="var(--blue)" />
          <MacroRow label="Gordura" value={intake.fat} goal={goal.fatG} color="var(--orange)" />
          <MacroRow label="Fibras" value={intake.fiber} goal={goal.fiberG} color="#b48cff" />
          <MacroRow label="Água" value={water} goal={goal.waterMl} color="var(--water)" unit="ml" />
        </div>
        {isToday && entries.length > 0 && <p class="small muted" style={{ marginBottom: 0 }}>{adaptiveMessage(rem, new Date().getHours())}</p>}
        {intake.uncertain > 0 && <p class="tiny faint">{intake.uncertain} item(ns) marcados como estimativa.</p>}
      </Card>
      {slots.map((s) => {
        const list = entries.filter((e) => e.slot === s.slot);
        const tot = intake.bySlot[s.slot];
        return (
          <Card key={s.slot} title={<h3>{s.label} <span class="tiny faint">{s.time}{s.optional ? ' · opcional' : ''}</span></h3>}
            action={<Button small variant="ghost" icon="plus" aria-label={`Adicionar em ${s.label}`} onClick={() => openAddFood({ date, slot: s.slot })}>Adicionar</Button>}>
            {list.length === 0 ? <p class="small faint" style={{ margin: 0 }}>Nada registrado.</p> : (
              <div class="list">
                {list.map((e) => <EntryRow key={e.id} e={e} />)}
              </div>
            )}
            {tot && <div class="tiny muted" style={{ marginTop: '0.4rem' }}>Total: {fmt(tot.kcal)} kcal · P {fmt(tot.protein, 1)} · C {fmt(tot.carbs, 1)} · G {fmt(tot.fat, 1)} · fibras {fmt(tot.fiber, 1)}</div>}
          </Card>
        );
      })}
      <p class="tiny faint">Fonte principal: Tabela TACO 4ª ed. (NEPA/UNICAMP) e medidas caseiras IBGE/POF 2008-2009. Itens de Open Food Facts são colaborativos: confira o rótulo.</p>
    </>
  );
}

function EntryRow({ e }: { e: MealEntry }) {
  const { repo } = useServices();
  const edit = () => openSheet({
    id: 'entry', title: e.foodName, render: (close) => <EditEntry e={e} close={close} />,
  });
  return (
    <Row
      title={<>{e.foodName}{e.uncertain && <span class="badge orange" style={{ marginLeft: '0.35rem' }}>estimativa</span>}</>}
      meta={`${fmt(e.grams)} g${e.measureLabel ? ` · ${e.measureLabel}` : ''} · ${fmt(e.kcal)} kcal · P ${fmt(e.protein, 1)} g · ${e.dataSource}`}
      onClick={edit}
      right={<button class="btn icon ghost" aria-label={`Excluir ${e.foodName}`} onClick={(ev) => {
        ev.stopPropagation();
        void act(async () => {
          await repo.deleteEntry(e.id);
          toast('Item removido', 'info', { label: 'Desfazer', run: () => void repo.db.put('mealEntries', e) });
        });
      }}><Icon name="trash" /></button>}
    />
  );
}

function EditEntry({ e, close }: { e: MealEntry; close: () => void }) {
  const { repo } = useServices();
  const [g, setG] = useState<number | null>(e.grams);
  return (
    <div class="col">
      <Field label="Quantidade (g)"><NumberInput value={g} onChange={setG} big suffix="g" label="gramas" /></Field>
      <p class="small muted">Os nutrientes serão recalculados proporcionalmente ({fmt(e.kcal / e.grams * 100)} kcal/100 g).</p>
      <div class="grid2">
        <Button variant="danger" icon="trash" onClick={async () => { await act(() => repo.deleteEntry(e.id), 'Removido'); close(); }}>Excluir</Button>
        <Button variant="primary" disabled={!g || g <= 0} onClick={async () => { await act(() => repo.updateEntryGrams(e.id, g!), 'Atualizado'); close(); }}>Salvar</Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ cardápio
function Menu() {
  const { engine, repo } = useServices();
  const [day, setDay] = useState(0);
  const q = useQuery(async () => ({ week: await engine.weeklyMenu(), goal: await repo.goalFor(today()) }));
  if (q.error) return <ErrorBox error={q.error} retry={q.reload} />;
  if (!q.data) return <Loading rows={4} />;
  const plan = q.data.week[day] ?? [];
  const date = addDays(today(), day);
  const total = plan.reduce((a, m) => a + (m.suggestion?.total.kcal ?? 0), 0);
  const prot = plan.reduce((a, m) => a + (m.suggestion?.total.protein ?? 0), 0);
  return (
    <>
      <div class="chips">
        {q.data.week.map((_, i) => {
          const d = addDays(today(), i);
          return <button key={i} class={`chip ${i === day ? 'on' : ''}`} onClick={() => setDay(i)}>{i === 0 ? 'Hoje' : `${weekdayShort(weekday(d))} ${d.slice(8)}`}</button>;
        })}
      </div>
      <Card class="tight">
        <div class="row between small">
          <span>Planejado: <b class="num">{fmt(total)} kcal</b> · P <b class="num">{fmt(prot)} g</b></span>
          <span class="muted">Meta {fmt(q.data.goal.kcal)} kcal · {fmt(q.data.goal.proteinG)} g</span>
        </div>
        <p class="tiny faint" style={{ margin: '0.4rem 0 0' }}>Sugestões geradas localmente com sua despensa, preferências e histórico. Ajuste à vontade — nenhum dia "está perdido".</p>
      </Card>
      {plan.map((m) => (
        <div key={m.slot}>
          <SectionTitle>{m.label} · {m.time}</SectionTitle>
          {m.suggestion ? <SuggestionCard sug={m.suggestion} slot={m.slot as MealSlot} date={date} close={day === 0 ? () => toast('Adicionado ao diário de hoje') : undefined} /> : <p class="small faint">Sem sugestão compatível (falta alimento na base).</p>}
        </div>
      ))}
      <Button block icon="cart" onClick={() => go('nutricao/compras')}>Gerar lista de compras da semana</Button>
    </>
  );
}

// ------------------------------------------------------------------ receitas
function Recipes() {
  const { repo } = useServices();
  const q = useQuery(() => repo.recipes());
  const [open, setOpen] = useState<string | null>(null);
  if (q.error) return <ErrorBox error={q.error} retry={q.reload} />;
  if (!q.data) return <Loading />;
  return (
    <>
      <Button block icon="plus" onClick={() => openSheet({ id: 'recipe', title: 'Nova receita', full: true, render: (close) => <RecipeEditor close={close} /> })}>Criar receita</Button>
      {q.data.map((r) => {
        const n = recipeNutrients(r, repo.foodMap);
        const isOpen = open === r.id;
        return (
          <Card key={r.id} onClick={isOpen ? undefined : () => setOpen(r.id)} label={`Abrir receita ${r.name}`}>
            <div class="row between">
              <div class="grow">
                <b>{r.name}</b>
                <div class="tiny muted">{r.servings} porções · {r.prepMinutes} min{r.marmita ? ' · marmita' : ''}{r.economic ? ' · econômica' : ''}</div>
              </div>
              <span class="small num">{fmt(n.perServing.kcal)} kcal<br /><span class="tiny muted">P {fmt(n.perServing.protein)} g</span></span>
            </div>
            {isOpen && (
              <div class="stack" style={{ marginTop: '0.75rem' }}>
                <div class="small muted">Por porção: C {fmt(n.perServing.carbs, 1)} g · G {fmt(n.perServing.fat, 1)} g · fibras {fmt(n.perServing.fiber, 1)} g{n.missing.length ? ` · ${n.missing.length} ingrediente(s) sem dado` : ''}</div>
                <ul class="small" style={{ paddingLeft: '1.1rem', margin: 0 }}>{r.ingredients.map((i) => <li key={i.foodId + i.name}>{i.name} — {fmt(i.grams)} g</li>)}</ul>
                <ol class="small" style={{ paddingLeft: '1.1rem', margin: 0 }}>{r.steps.map((s, i) => <li key={i} style={{ marginBottom: '0.3rem' }}>{s}</li>)}</ol>
                <div class="row wrap">
                  <Button small variant="primary" icon="plus" onClick={() => openAddFood({ initialQuery: r.name })}>Registrar porção</Button>
                  <Button small icon="cart" onClick={() => act(async () => {
                    const pantry = await repo.db.getAll<PantryItem>('pantry');
                    const items = r.ingredients.filter((i) => !pantry.some((p) => p.foodId === i.foodId && p.qty >= i.grams)).map((i) => ({
                      id: uid('si-'), name: i.name, qty: i.grams, unit: 'g' as PantryUnit, category: repo.foodMap.get(i.foodId) ? categoryForFood(repo.foodMap.get(i.foodId)!) : 'Outros', checked: false, foodId: i.foodId, reason: r.name,
                    }));
                    await repo.saveShoppingList({ id: uid('sl-'), title: `Receita: ${r.name}`, createdAt: Date.now(), items, status: 'aberta', generated: true });
                    go('nutricao/compras');
                  }, 'Lista criada')}>Lista de compras</Button>
                  {!r.builtin && <Button small variant="ghost" onClick={() => openSheet({ id: 'recipe', title: 'Editar receita', full: true, render: (close) => <RecipeEditor recipe={r} close={close} /> })}>Editar</Button>}
                  {!r.builtin && <Button small variant="danger" icon="trash" onClick={() => act(() => repo.db.delete('recipes', r.id), 'Receita excluída')}>Excluir</Button>}
                  <Button small variant="ghost" onClick={() => setOpen(null)}>Fechar</Button>
                </div>
              </div>
            )}
          </Card>
        );
      })}
    </>
  );
}

function RecipeEditor({ recipe, close }: { recipe?: Recipe; close: () => void }) {
  const { repo } = useServices();
  const [name, setName] = useState(recipe?.name ?? '');
  const [servings, setServings] = useState<number | null>(recipe?.servings ?? 2);
  const [minutes, setMinutes] = useState<number | null>(recipe?.prepMinutes ?? 20);
  const [ings, setIngs] = useState<RecipeIngredient[]>(recipe?.ingredients ?? []);
  const [steps, setSteps] = useState((recipe?.steps ?? []).join('\n'));
  const [query, setQuery] = useState('');
  const [marmita, setMarmita] = useState(recipe?.marmita ?? false);
  const results = query.length >= 2 ? searchFoods(repo.allFoods(), query, { limit: 6 }) : [];
  const n = recipeNutrients({ id: 'tmp', name, ingredients: ings, servings: servings || 1, steps: [], prepMinutes: 0, tags: [] }, repo.foodMap);
  const save = async () => {
    const ok = await act(async () => {
      if (!name.trim()) throw new Error('Dê um nome à receita.');
      if (!ings.length) throw new Error('Adicione ao menos um ingrediente.');
      await repo.db.put<Recipe>('recipes', {
        id: recipe?.id ?? uid('r-'), name: name.trim(), ingredients: ings, servings: Math.max(1, servings ?? 1), prepMinutes: minutes ?? 0,
        steps: steps.split('\n').map((s) => s.trim()).filter(Boolean), tags: [], marmita, builtin: false,
      });
      return true;
    }, 'Receita salva');
    if (ok) close();
  };
  return (
    <div class="col">
      <Field label="Nome"><input class="input" value={name} onInput={(e) => setName(e.currentTarget.value)} placeholder="Ex.: Omelete de forno" /></Field>
      <div class="grid2">
        <Field label="Porções"><NumberInput value={servings} onChange={setServings} label="porções" /></Field>
        <Field label="Preparo (min)"><NumberInput value={minutes} onChange={setMinutes} label="minutos" /></Field>
      </div>
      <SectionTitle>Ingredientes (peso cru, em g)</SectionTitle>
      {ings.map((i, k) => (
        <div class="row" key={k}>
          <span class="grow small ellipsis">{i.name}</span>
          <input class="input num" style={{ width: '5.5rem' }} inputMode="decimal" aria-label={`Gramas de ${i.name}`} value={i.grams}
            onInput={(e) => { const v = parseNumber(e.currentTarget.value); if (v != null) setIngs(ings.map((x, j) => (j === k ? { ...x, grams: v } : x))); }} />
          <button class="btn icon ghost" aria-label={`Remover ${i.name}`} onClick={() => setIngs(ings.filter((_, j) => j !== k))}><Icon name="close" /></button>
        </div>
      ))}
      <input class="input" type="search" placeholder="Buscar ingrediente (ex.: frango, arroz)" value={query} onInput={(e) => setQuery(e.currentTarget.value)} aria-label="Buscar ingrediente" />
      {results.map((f) => <Row key={f.id} title={f.name} meta={`${fmt(f.kcal)} kcal/100 g`} onClick={() => { setIngs([...ings, { foodId: f.id, name: f.name, grams: 100 }]); setQuery(''); }} />)}
      <Field label="Modo de preparo (um passo por linha)"><textarea class="input" rows={5} value={steps} onInput={(e) => setSteps(e.currentTarget.value)} /></Field>
      <ToggleRow title="Serve como marmita" checked={marmita} onChange={setMarmita} />
      <div class="notice">Por porção: {fmt(n.perServing.kcal)} kcal · P {fmt(n.perServing.protein, 1)} g · C {fmt(n.perServing.carbs, 1)} g · G {fmt(n.perServing.fat, 1)} g{n.missing.length ? ` · ${n.missing.length} sem dado` : ''}</div>
      <Button variant="primary" block onClick={save}>Salvar receita</Button>
    </div>
  );
}

// ------------------------------------------------------------------ despensa
function Pantry() {
  const { repo } = useServices();
  const q = useQuery(() => repo.db.getAll<PantryItem>('pantry'));
  if (q.error) return <ErrorBox error={q.error} retry={q.reload} />;
  if (!q.data) return <Loading />;
  const groups = new Map<string, PantryItem[]>();
  for (const p of [...q.data].sort((a, b) => a.name.localeCompare(b.name))) groups.set(p.category, [...(groups.get(p.category) ?? []), p]);
  const add = (item?: PantryItem) => openSheet({ id: 'pantry', title: item ? item.name : 'Item da despensa', render: (close) => <PantryEditor item={item} close={close} /> });
  return (
    <>
      <div class="notice">A despensa é baixada automaticamente quando você registra uma refeição com um alimento cadastrado aqui. Compras só entram quando você confirma.</div>
      <Button block icon="plus" onClick={() => add()}>Adicionar item</Button>
      {q.data.length === 0 && <Empty icon="🥫" title="Despensa vazia" text="Cadastre o que você tem em casa para receber sugestões que usam esses itens." />}
      {[...groups].map(([cat, list]) => (
        <Card key={cat} title={<h3>{cat}</h3>}>
          <div class="list">
            {list.map((p) => (
              <Row key={p.id} title={<>{p.name}{p.leftover && <span class="badge blue" style={{ marginLeft: '0.3rem' }}>sobra</span>}</>}
                meta={<>{formatQty(p.qty, p.unit)}{p.qty <= p.lowAt ? <span class="orange"> · acabando</span> : ''}{p.expiresOn ? ` · validade ${formatShortDate(p.expiresOn)}` : ''}{p.pricePerUnit != null ? ` · R$ ${fmt(p.pricePerUnit, 2)}${p.priceUnitLabel ? `/${p.priceUnitLabel}` : ''}` : ''}</>}
                onClick={() => add(p)} />
            ))}
          </div>
        </Card>
      ))}
    </>
  );
}

function PantryEditor({ item, close }: { item?: PantryItem; close: () => void }) {
  const { repo } = useServices();
  const [name, setName] = useState(item?.name ?? '');
  const [foodId, setFoodId] = useState(item?.foodId);
  const [qty, setQty] = useState<number | null>(item?.qty ?? null);
  const [unit, setUnit] = useState<PantryUnit>(item?.unit ?? 'g');
  const [lowAt, setLowAt] = useState<number | null>(item?.lowAt ?? (item?.unit === 'un' ? 2 : 200));
  const [gpu, setGpu] = useState<number | null>(item?.gramsPerUnit ?? null);
  const [cat, setCat] = useState(item?.category ?? 'Mercearia');
  const [price, setPrice] = useState<number | null>(item?.pricePerUnit ?? null);
  const [priceLabel, setPriceLabel] = useState(item?.priceUnitLabel ?? '');
  const [leftover, setLeftover] = useState(item?.leftover ?? false);
  const [expires, setExpires] = useState(item?.expiresOn ?? '');
  const results = !foodId && name.length >= 2 ? searchFoods(repo.allFoods(), name, { limit: 4 }) : [];
  const save = async () => {
    const ok = await act(async () => {
      if (!name.trim()) throw new Error('Informe o nome.');
      if (qty == null) throw new Error('Informe a quantidade.');
      await repo.savePantry({ id: item?.id, name: name.trim(), foodId, qty, unit, lowAt: lowAt ?? 0, gramsPerUnit: gpu ?? undefined, category: cat, pricePerUnit: price ?? undefined, priceUnitLabel: priceLabel || undefined, leftover, expiresOn: expires || undefined });
      return true;
    }, 'Despensa atualizada');
    if (ok) close();
  };
  return (
    <div class="col">
      <Field label="Nome"><input class="input" value={name} onInput={(e) => { setName(e.currentTarget.value); setFoodId(undefined); }} placeholder="Ex.: Arroz branco" /></Field>
      {results.length > 0 && (
        <div class="card tight">
          <div class="tiny muted">Vincular a um alimento da base (para baixa automática):</div>
          {results.map((f) => <Row key={f.id} title={f.name} onClick={() => { setFoodId(f.id); setName(f.name.split(',')[0]); setCat(categoryForFood(f)); }} />)}
        </div>
      )}
      {foodId && <div class="tiny lime">✓ Vinculado à base ({repo.foodMap.get(foodId)?.name ?? foodId})</div>}
      <div class="grid2">
        <Field label="Quantidade"><NumberInput value={qty} onChange={setQty} label="quantidade" /></Field>
        <Field label="Unidade"><Segmented options={[{ value: 'g', label: 'g' }, { value: 'ml', label: 'ml' }, { value: 'un', label: 'un' }]} value={unit} onChange={setUnit} /></Field>
      </div>
      <div class="grid2">
        <Field label="Avisar quando ≤"><NumberInput value={lowAt} onChange={setLowAt} label="estoque mínimo" /></Field>
        {unit === 'un' && <Field label="Gramas por unidade"><NumberInput value={gpu} onChange={setGpu} label="gramas por unidade" /></Field>}
      </div>
      <Field label="Categoria">
        <select class="input" value={cat} onChange={(e) => setCat(e.currentTarget.value)}>{PANTRY_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
      </Field>
      <div class="grid2">
        <Field label="Preço real pago (R$)" hint="opcional — você informa"><NumberInput value={price} onChange={setPrice} step={0.01} label="preço" /></Field>
        <Field label="por"><input class="input" value={priceLabel} placeholder="kg, pacote…" onInput={(e) => setPriceLabel(e.currentTarget.value)} /></Field>
      </div>
      <Field label="Validade (opcional)"><input class="input" type="date" value={expires} onInput={(e) => setExpires(e.currentTarget.value)} /></Field>
      <ToggleRow title="É sobra de refeição" checked={leftover} onChange={setLeftover} />
      <div class="grid2">
        {item ? <Button variant="danger" icon="trash" onClick={async () => { await act(() => repo.db.delete('pantry', item.id), 'Removido'); close(); }}>Excluir</Button> : <span />}
        <Button variant="primary" onClick={save}>Salvar</Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ compras
function Shopping() {
  const { repo, engine } = useServices();
  const q = useQuery(async () => (await repo.db.getAll<ShoppingList>('shoppingLists')).sort((a, b) => b.createdAt - a.createdAt));
  const [busy, setBusy] = useState(false);
  if (q.error) return <ErrorBox error={q.error} retry={q.reload} />;
  if (!q.data) return <Loading />;
  const open = q.data.filter((l) => l.status === 'aberta');
  const done = q.data.filter((l) => l.status === 'concluida').slice(0, 5);
  const generate = async () => {
    setBusy(true);
    await act(async () => {
      const items = await engine.weeklyShopping();
      await repo.saveShoppingList({ id: uid('sl-'), title: `Semana de ${formatShortDate(today())}`, createdAt: Date.now(), weekStart: today(), items, status: 'aberta', generated: true });
    }, 'Lista gerada a partir do cardápio e da despensa');
    setBusy(false);
  };
  return (
    <>
      <div class="grid2">
        <Button variant="primary" icon="spark" busy={busy} onClick={generate}>Gerar da semana</Button>
        <Button icon="plus" onClick={() => act(() => repo.saveShoppingList({ id: uid('sl-'), title: 'Lista manual', createdAt: Date.now(), items: [], status: 'aberta', generated: false }))}>Lista vazia</Button>
      </div>
      {open.length === 0 && <Empty icon="🛒" title="Nenhuma lista aberta" text="Gere a lista da semana: o FORGE soma o cardápio, desconta a despensa e inclui o que está acabando." />}
      {open.map((l) => <ShoppingListCard key={l.id} list={l} />)}
      {done.length > 0 && (
        <>
          <SectionTitle>Concluídas</SectionTitle>
          {done.map((l) => <Row key={l.id} title={l.title} meta={`${l.items.filter((i) => i.checked).length} itens comprados${listCost(l.items) != null ? ` · R$ ${fmt(listCost(l.items)!, 2)}` : ''}`} />)}
        </>
      )}
    </>
  );
}

function ShoppingListCard({ list }: { list: ShoppingList }) {
  const { repo } = useServices();
  const [newItem, setNewItem] = useState('');
  const save = (items = list.items) => repo.saveShoppingList({ ...list, items, updatedAt: Date.now() });
  const text = shoppingText(list.title, list.items);
  const cost = listCost(list.items);
  const checked = list.items.filter((i) => i.checked).length;
  return (
    <Card title={<h3>{list.title}</h3>} action={<span class="small muted">{checked}/{list.items.length}</span>}>
      <div class="list">
        {list.items.map((i) => (
          <div class="list-row" key={i.id}>
            <input type="checkbox" checked={i.checked} aria-label={`Comprado: ${i.name}`} style={{ width: '1.3rem', height: '1.3rem', accentColor: 'var(--lime)' }}
              onChange={(e) => void act(() => save(list.items.map((x) => (x.id === i.id ? { ...x, checked: e.currentTarget.checked } : x))))} />
            <div class="grow">
              <div style={{ textDecoration: i.checked ? 'line-through' : undefined, fontWeight: 600 }} class="small">{i.name}</div>
              <div class="meta">{formatQty(i.qty, i.unit)} · {i.category}{i.reason ? ` · ${i.reason}` : ''}</div>
            </div>
            <input class="input num" style={{ width: '5.2rem', padding: '0.4rem' }} inputMode="decimal" placeholder="R$" aria-label={`Preço pago por ${i.name}`} value={i.price ?? ''}
              onChange={(e) => { const v = parseNumber(e.currentTarget.value); void act(() => save(list.items.map((x) => (x.id === i.id ? { ...x, price: v ?? undefined } : x)))); }} />
            <button class="btn icon ghost" aria-label={`Remover ${i.name}`} onClick={() => void act(() => save(list.items.filter((x) => x.id !== i.id)))}><Icon name="close" /></button>
          </div>
        ))}
      </div>
      <form class="row" style={{ marginTop: '0.5rem' }} onSubmit={(e) => {
        e.preventDefault();
        if (!newItem.trim()) return;
        void act(() => save([...list.items, { id: uid('si-'), name: newItem.trim(), qty: 1, unit: 'un', category: 'Outros', checked: false }]));
        setNewItem('');
      }}>
        <input class="input grow" placeholder="Adicionar item" value={newItem} onInput={(e) => setNewItem(e.currentTarget.value)} aria-label="Novo item" />
        <Button small type="submit" icon="plus">Add</Button>
      </form>
      {cost != null && <p class="small">Total informado: <b>R$ {fmt(cost, 2)}</b> <Tag kind="fato" /></p>}
      <p class="tiny faint">Preços são apenas os que você digitar; o FORGE não consulta nem estima preços.</p>
      <div class="row wrap" style={{ marginTop: '0.5rem' }}>
        <a class="btn small" href={whatsappUrl(text)} target="_blank" rel="noopener noreferrer"><Icon name="share" /> WhatsApp</a>
        <Button small icon="share" onClick={() => shareText(text, list.title)}>Compartilhar</Button>
        <Button small variant="primary" icon="check" disabled={!checked} onClick={() => act(async () => {
          if (!confirm(`Adicionar ${checked} item(ns) marcados à despensa e concluir a lista?`)) return;
          const n = await repo.addPurchasedToPantry(list);
          toast(`${n} item(ns) adicionados à despensa`);
        })}>Concluir compra</Button>
        <Button small variant="ghost" icon="trash" onClick={() => act(async () => { if (confirm('Excluir esta lista?')) await repo.db.delete('shoppingLists', list.id); })}>Excluir</Button>
      </div>
    </Card>
  );
}


