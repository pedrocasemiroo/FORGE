import { useEffect, useRef, useState } from 'preact/hooks';
import { parseIntent, HELP_TEXT, UNIT_GRAMS_HINT, type Intent } from '../../core/assistant';
import { searchFoods } from '../../core/foods';
import { suggestMeals, BUILTIN_RECIPES, recipeNutrients, foodSubstitutes } from '../../core/mealplan';
import { EXERCISES, EXERCISE_MAP } from '../../core/exercises';
import { frequentFoods } from '../../core/memory';
import { fmt, normalize, nutrientsFor, gramsFromMeasure } from '../../core/units';
import { hhmmToMinutes, nowMinutes, today } from '../../core/dates';
import { SLOT_LABEL } from '../../core/defaults';
import { totalSeconds } from '../../core/running';
import type { Food, MealSlot, MemoryItem, PantryItem } from '../../core/types';
import { useServices, openSheet, go, toast } from '../state';
import { Button, Icon } from '../components';
import { listen, speak, speechRecognitionAvailable } from '../../services/device';
import { openAddFood, openWhatToEat } from './food';
import type { Repo } from '../../data/repo';
import type { Engine } from '../../data/engine';

interface Msg {
  from: 'user' | 'ai';
  text: string;
  actions?: { label: string; primary?: boolean; run: () => Promise<string | void> | string | void }[];
}

export function openAssistant(voice = false, initial?: string) {
  openSheet({ id: 'ai', title: 'FORGE AI', render: (close) => <Assistant close={close} autoVoice={voice} initial={initial} /> });
}

function Assistant({ close, autoVoice, initial }: { close: () => void; autoVoice: boolean; initial?: string }) {
  const { repo, engine } = useServices();
  const [msgs, setMsgs] = useState<Msg[]>([
    { from: 'ai', text: 'Oi! Sou o FORGE AI, um assistente local: interpreto comandos e uso apenas seus dados registrados, sem enviar nada para fora do aparelho. Diga, por exemplo: “bebi 500 ml”, “quanto falta de proteína?” ou “o que posso comer agora?”.' },
  ]);
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const stopRef = useRef<() => void>(() => {});
  const end = useRef<HTMLDivElement>(null);
  const [voiceOn, setVoiceOn] = useState(false);

  useEffect(() => { void repo.settings().then((s) => setVoiceOn(s.voiceFeedback)); }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs]);
  useEffect(() => {
    if (initial) void send(initial);
    else if (autoVoice) startVoice();
    return () => stopRef.current();
  }, []);

  const push = (m: Msg) => setMsgs((list) => [...list, m]);
  const reply = (text: string, actions?: Msg['actions']) => {
    push({ from: 'ai', text, actions });
    if (voiceOn) speak(text.slice(0, 280));
  };

  async function send(input: string) {
    const t = input.trim();
    if (!t) return;
    push({ from: 'user', text: t });
    setText('');
    try {
      const r = await respond(parseIntent(t), repo, engine, close);
      reply(r.text, r.actions);
    } catch (e) {
      reply(`Não consegui concluir: ${(e as Error).message}`);
    }
  }

  function startVoice() {
    setListening(true);
    stopRef.current = listen(
      (txt, final) => {
        setText(txt);
        if (final) {
          setListening(false);
          void send(txt);
        }
      },
      (err) => {
        setListening(false);
        toast(err, 'err');
      },
    );
  }

  return (
    <div class="col" style={{ minHeight: '55dvh' }}>
      <div class="chat" aria-live="polite">
        {msgs.map((m) => (
          <div class={`msg ${m.from}`}>
            {m.text}
            {m.actions && (
              <div class="row wrap" style={{ marginTop: '0.5rem' }}>
                {m.actions.map((a) => (
                  <Button small variant={a.primary ? 'primary' : undefined} onClick={async () => {
                    const out = await a.run();
                    if (typeof out === 'string') reply(out);
                  }}>{a.label}</Button>
                ))}
              </div>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      <div class="chips">
        {['O que posso comer agora?', 'Quanto falta de proteína?', 'Treino de hoje', 'Bebi 500 ml', 'Como está minha evolução?', 'Lista de compras'].map((s) => <button class="chip" onClick={() => send(s)}>{s}</button>)}
      </div>
      <form class="row" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <input class="input grow" value={text} placeholder={listening ? 'Ouvindo…' : 'Pergunte ou registre…'} aria-label="Mensagem para o FORGE AI" onInput={(e) => setText((e.target as HTMLInputElement).value)} />
        {speechRecognitionAvailable() && (
          <button type="button" class={`btn icon ${listening ? 'primary' : ''}`} aria-label={listening ? 'Parar' : 'Falar'} onClick={() => (listening ? (stopRef.current(), setListening(false)) : startVoice())}>
            <Icon name="mic" />
          </button>
        )}
        <button type="submit" class="btn primary icon" aria-label="Enviar"><Icon name="chevron" /></button>
      </form>
      <p class="tiny faint">Motor determinístico offline. Não faz diagnósticos nem altera medicamentos. Comandos por voz usam o reconhecimento do navegador (no iPhone, processado pela Apple).</p>
    </div>
  );
}

function findFood(repo: Repo, query: string, mem: MemoryItem[]): Food | undefined {
  return searchFoods(repo.allFoods(), query, { frequency: frequentFoods(mem, 50), limit: 5 }).find((f) => f.kcal != null);
}

async function respond(intent: Intent, repo: Repo, engine: Engine, close: () => void): Promise<{ text: string; actions?: Msg['actions'] }> {
  const ctx = await repo.buildContext();
  switch (intent.type) {
    case 'agua': {
      const e = await repo.addWater(intent.ml, today(), 'voz');
      const total = ctx.waterMl + intent.ml;
      return { text: `Registrei ${intent.ml} ml de água. Hoje: ${fmt(total)} de ${fmt(ctx.waterGoal)} ml.`, actions: [{ label: 'Desfazer', run: async () => { await repo.db.delete('water', e.id); return 'Registro de água desfeito.'; } }] };
    }
    case 'peso':
      return { text: `Registrar peso de ${fmt(intent.kg, 1)} kg hoje?`, actions: [
        { label: 'Confirmar', primary: true, run: async () => { await repo.addWeight(intent.kg, today(), 'voz'); return 'Peso registrado. Lembre: decisões usam a média de 7 dias.'; } },
        { label: 'Cancelar', run: () => 'Ok, não registrei.' },
      ] };
    case 'sono':
      return { text: `Registrar ${fmt(intent.hours, 1)} h de sono na noite passada?`, actions: [{ label: 'Confirmar', primary: true, run: async () => { await repo.addSleep({ date: today(), hours: intent.hours, source: 'voz' }); return 'Sono registrado.'; } }] };
    case 'fome':
      await repo.addHunger({ date: today(), hunger: intent.value });
      return { text: `Fome ${intent.value}/10 registrada.${intent.value >= 7 ? ' Quer sugestões com mais volume e proteína?' : ''}`, actions: intent.value >= 7 ? [{ label: 'Ver sugestões', run: () => { close(); setTimeout(openWhatToEat, 80); } }] : undefined };
    case 'energia':
      await repo.addMood({ date: today(), energy: intent.value });
      return { text: `Energia ${intent.value}/10 registrada.` };
    case 'estresse':
      await repo.addMood({ date: today(), stress: intent.value });
      return { text: `Estresse ${intent.value}/10 registrado. Se estiver difícil, uma caminhada leve ou respiração lenta por 2 minutos pode ajudar. Para ansiedade persistente, converse com seu médico.` };
    case 'passos':
      await repo.setActivity(today(), { steps: intent.steps }, 'voz');
      return { text: `${fmt(intent.steps)} passos registrados para hoje.` };
    case 'comida': {
      const mem = await repo.db.getAll<MemoryItem>('memory');
      const food = findFood(repo, intent.query, mem);
      if (!food) return { text: `Não encontrei “${intent.query}” na base. Quer buscar manualmente?`, actions: [{ label: 'Abrir busca', run: () => { close(); setTimeout(() => openAddFood({ initialQuery: intent.query }), 80); } }] };
      let grams: number | null = null;
      let how = '';
      if (intent.unit === 'g' && intent.qty) grams = intent.qty;
      else if (intent.unit === 'medida' && intent.measure) {
        const m = food.measures.find((x) => normalize(x.n).includes(normalize(intent.measure!)));
        if (m) { grams = gramsFromMeasure(m, intent.qty ?? 1); how = `${fmt(intent.qty ?? 1, 1)} ${m.n}`; }
      } else if (intent.unit === 'un' && intent.qty) {
        const m = food.measures.find((x) => /unidade|fatia|filé|bife/.test(x.n));
        const hint = UNIT_GRAMS_HINT[normalize(intent.query)];
        if (m) { grams = gramsFromMeasure(m, intent.qty); how = `${fmt(intent.qty, 1)} ${m.n}`; }
        else if (hint) { grams = hint * intent.qty; how = `${fmt(intent.qty, 1)} unidade(s) (≈${hint} g cada, estimativa)`; }
      }
      const slot: MealSlot = intent.slot ?? (ctx.nextMeal?.slot as MealSlot) ?? 'lanche-tarde';
      if (!grams) return { text: `Encontrei “${food.name}”. Qual a quantidade?`, actions: [{ label: 'Informar quantidade', primary: true, run: () => { close(); setTimeout(() => openAddFood({ initialQuery: intent.query, slot }), 80); } }] };
      const n = nutrientsFor(food, grams);
      return { text: `${food.name}${how ? ` — ${how}` : ''} = ${fmt(grams)} g · ${fmt(n.kcal)} kcal · ${fmt(n.protein, 1)} g proteína. Registrar em ${SLOT_LABEL[slot]}?`, actions: [
        { label: 'Confirmar', primary: true, run: async () => { await repo.addFood({ date: today(), slot, food, grams: grams!, measureLabel: how || undefined, source: 'voz', uncertain: intent.unit !== 'g' }); return 'Registrado! Metas restantes atualizadas.'; } },
        { label: 'Ajustar', run: () => { close(); setTimeout(() => openAddFood({ initialQuery: intent.query, slot, initialGrams: grams! }), 80); } },
      ] };
    }
    case 'o-que-comer': {
      const pantry = await repo.db.getAll<PantryItem>('pantry');
      const mem = await repo.db.getAll<MemoryItem>('memory');
      const slot = (ctx.nextMeal?.slot as MealSlot) ?? 'lanche-tarde';
      const toWorkout = ctx.workoutDay && !ctx.workoutSession ? hhmmToMinutes(ctx.settings.routine.workout) - nowMinutes() : null;
      const s = suggestMeals({ slot, targetKcal: ctx.nextMeal?.kcal ?? Math.max(250, ctx.remaining.kcal), remainingProtein: ctx.remaining.protein, hunger: ctx.hunger?.hunger ?? null, sweetCraving: ctx.hunger?.sweetCraving ?? null, minutesToWorkout: toWorkout, pantry, preferences: ctx.profile.foodPreferences, frequentFoodIds: frequentFoods(mem) }, repo.foodMap, 3);
      if (!s.length) return { text: 'Não tenho sugestões para este horário. Use a busca de alimentos.' };
      return { text: `Para ${SLOT_LABEL[slot]} (~${fmt(ctx.nextMeal?.kcal ?? ctx.remaining.kcal)} kcal):\n${s.map((x, i) => `${i + 1}. ${x.template.title} — ${fmt(x.total.kcal)} kcal, ${fmt(x.total.protein)} g proteína${x.reasons.length ? ` (${x.reasons[0]})` : ''}`).join('\n')}`, actions: [{ label: 'Ver detalhes', run: () => { close(); setTimeout(openWhatToEat, 80); } }] };
    }
    case 'restante': {
      const r = ctx.remaining;
      const parts: Record<string, string> = {
        calorias: `${fmt(Math.max(0, r.kcal))} kcal`, proteina: `${fmt(Math.max(0, r.protein))} g de proteína`, carboidrato: `${fmt(Math.max(0, r.carbs))} g de carboidratos`,
        gordura: `${fmt(Math.max(0, r.fat))} g de gorduras`, fibra: `${fmt(Math.max(0, r.fiber))} g de fibras`, agua: `${fmt(Math.max(0, ctx.waterGoal - ctx.waterMl))} ml de água`,
      };
      if (intent.nutrient === 'tudo') return { text: `Faltam hoje: ${Object.values(parts).join(', ')}.` };
      return { text: `Faltam ${parts[intent.nutrient === 'calorias' ? 'calorias' : intent.nutrient]} hoje.` };
    }
    case 'treino-hoje': {
      if (!ctx.workoutDay) return { text: `Hoje não há musculação planejada.${ctx.runWorkout ? ` Corrida: ${ctx.runWorkout.title}.` : ' Descanso ativo: caminhe e alongue.'}` };
      const list = ctx.workoutDay.exercises.map((e) => `• ${EXERCISE_MAP.get(e.exerciseId)?.name}: ${e.sets}×${e.repMin}–${e.repMax}, descanso ${e.restSec}s`).join('\n');
      return { text: `${ctx.workoutDay.title} às ${ctx.settings.routine.workout} (${ctx.workoutDay.focus}).\n${list}${ctx.recovery.level !== 'ok' ? `\nRecuperação ${ctx.recovery.level}: mantenha as cargas.` : ''}`, actions: [{ label: 'Abrir treino', primary: true, run: () => { close(); go('treino'); } }] };
    }
    case 'corrida':
      if (intent.action === 'iniciar') { close(); go('treino/corrida/ao-vivo'); return { text: 'Abrindo a corrida.' }; }
      return { text: ctx.runWorkout ? `${ctx.runWorkout.title} — cerca de ${Math.round(totalSeconds(ctx.runWorkout) / 60)} min. Ritmo do teste da fala.` : 'Hoje não há corrida planejada.', actions: [{ label: 'Ver plano', run: () => { close(); go('treino/corrida'); } }] };
    case 'substituir': {
      const t = normalize(intent.target);
      const ex = EXERCISES.find((e) => normalize(e.name).includes(t) || t.includes(normalize(e.name).split(' ')[0]));
      if (ex) return { text: `Substituições para ${ex.name}: ${ex.substitutions.map((s) => EXERCISE_MAP.get(s)?.name).join(', ')}. Use se houver desconforto ou o aparelho estiver ocupado.` };
      const mem = await repo.db.getAll<MemoryItem>('memory');
      const food = findFood(repo, intent.target, mem);
      if (food) {
        const subs = foodSubstitutes(food, repo.tacoFoods, 4);
        return { text: subs.length ? `Trocas para 100 g de ${food.name} (calorias equivalentes):\n${subs.map((s) => `• ${s.food.name}: ${fmt(s.grams)} g`).join('\n')}` : 'Não encontrei substituições equivalentes.' };
      }
      return { text: 'Não identifiquei o exercício ou alimento. Tente “substituir supino” ou “substituir arroz”.' };
    }
    case 'evolucao': {
      const f = ctx.weightForecast;
      const lines = [ctx.weightAvg7 != null ? `Média de peso (7 dias): ${fmt(ctx.weightAvg7, 1)} kg.` : 'Sem pesagens registradas.', f ? f.message : '', `Jornada: dia ${ctx.journey.day}/${ctx.journey.totalDays} (${ctx.journey.phase.name}).`];
      return { text: lines.filter(Boolean).join('\n'), actions: [{ label: 'Abrir Evolução', run: () => { close(); go('evolucao'); } }] };
    }
    case 'compras': {
      const items = await engine.weeklyShopping();
      return { text: items.length ? `Para o cardápio da semana faltam ${items.length} itens, por exemplo: ${items.slice(0, 5).map((i) => i.name.split(',')[0]).join(', ')}.` : 'Sua despensa cobre o cardápio da semana.', actions: [{ label: 'Abrir compras', primary: true, run: () => { close(); go('nutricao/compras'); } }] };
    }
    case 'receita': {
      const list = BUILTIN_RECIPES.filter((r) => !intent.ingredient || normalize(r.name + ' ' + r.tags.join(' ') + r.ingredients.map((i) => i.name).join(' ')).includes(normalize(intent.ingredient)));
      if (!list.length) return { text: 'Nenhuma receita encontrada com esse ingrediente.' };
      return { text: list.map((r) => { const n = recipeNutrients(r, repo.foodMap); return `• ${r.name}: ${fmt(n.perServing.kcal)} kcal e ${fmt(n.perServing.protein)} g proteína/porção, ${r.prepMinutes} min`; }).join('\n'), actions: [{ label: 'Ver receitas', run: () => { close(); go('nutricao/receitas'); } }] };
    }
    case 'briefing':
      close();
      go('hoje/briefing');
      return { text: 'Abrindo o briefing.' };
    case 'revisao':
      close();
      go('hoje/noite');
      return { text: 'Abrindo a revisão do dia.' };
    case 'recuperacao':
      return { text: `Recuperação (autorrelato + sono): ${ctx.recovery.level}${ctx.recovery.reasons.length ? ` — ${ctx.recovery.reasons.join(', ')}` : ''}. ${ctx.recovery.level === 'baixa' ? 'Hoje, mantenha cargas e priorize técnica, sono e alimentação.' : 'Siga o plano normalmente.'}` };
    case 'medicamento':
      return { text: 'Posso apenas lembrar horários cadastrados e registrar se você tomou. Não faço recomendações nem altero doses — isso é com seu médico.', actions: [{ label: 'Abrir medicamentos', run: () => { close(); go('hoje/medicamentos'); } }] };
    case 'ajuda':
      return { text: `Exemplos:\n${HELP_TEXT.map((h) => `• ${h}`).join('\n')}` };
    default:
      return { text: 'Não entendi. Exemplos:\n' + HELP_TEXT.slice(0, 4).map((h) => `• ${h}`).join('\n') };
  }
}
