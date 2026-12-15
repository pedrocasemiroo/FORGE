# Arquitetura

```
index.html ─ src/main.tsx ─ src/ui/app.tsx (boot, bloqueio, onboarding, rotas, Autopilot ao abrir)
                               │
         ┌─────────────────────┼──────────────────────────┐
     src/ui/screens/*      src/ui/sheets/*           src/ui/components.tsx, charts.tsx (SVG)
         │  (Preact, hash router, useQuery reativo à revisão do banco)
         ▼
   src/data/engine.ts  ← FORGE Intelligence Engine + Autopilot (14 tarefas)
   src/data/repo.ts    ← casos de uso (registrar, metas, contexto do dia, backup, integridade)
   src/data/db.ts      ← IndexedDB: 39 stores, índices, migrações, instantâneos
   src/data/security.ts, log.ts
         │
   src/core/*          ← domínio PURO (sem DOM/IO), 100% testável e portável para Swift
   src/services/*      ← fronteira com o aparelho/rede (voz, GPS, notificações, Saúde, OFF, clima)
```

## Domínio (`src/core`)
| Módulo | Responsabilidade |
|---|---|
| `nutrition.ts` | Mifflin-St Jeor, gasto por exercício (MET líquido), metas (déficit limitado a 25% e nunca abaixo do basal), proteína/gordura/carbo/fibras, hidratação progressiva, restante do dia, redistribuição entre refeições, mensagens adaptativas sem culpa |
| `foods.ts` | Conversão TACO, busca com sinônimos/normalização, Open Food Facts, validação de EAN |
| `mealplan.ts` | Modelos de refeição com ids TACO, "O que posso comer agora?" (pontuação explicável), cardápio diário/semanal, receitas originais, substitutos |
| `training.ts`, `exercises.ts` | Plano A–E, e1RM (Epley), dupla progressão, recuperação por autorrelato, estagnação, deload, treinos perdidos |
| `running.ts` | 8 semanas, adaptação (avançar/repetir/recuar), Haversine e filtro de GPS, esteira |
| `trends.ts` | Médias móveis, EMA, regressão linear, **previsão com IC 95%** (exige ≥7 pontos em ≥14 dias) |
| `review.ts`, `reports.ts` | Revisão semanal com propostas, adesão diária, relatórios (fatos/estimativas/recomendações), CSV seguro |
| `journey.ts`, `briefing.ts`, `reminders.ts` | Fases dos 60 dias, Briefing/Revisão noturna, lembretes com horário silencioso e limite, ICS |
| `assistant.ts` | Interpretação de comandos em português (FORGE AI, determinístico) |
| `health.ts` | Parser de export do Apple Saúde (streaming), agregação diária, validação do payload do Atalho |
| `autopilot.ts` | Definição das tarefas, risco, política por modo de autonomia, agendamento |
| `pantry.ts`, `memory.ts` | Despensa, baixa automática, lista de compras; memória local |

## Dados
- **IndexedDB** (`forge`), versão = número de migrações em `MIGRATIONS`. Antes de migrar,
  o banco antigo é exportado para o banco `forge-snapshots`. Banco mais novo que o app → o app
  recusa abrir sem alterar nada.
- **Instantâneos:** diário (mantém 3), pré-migração (todos), pré-restauração (5).
- **Revisão reativa:** cada gravação emite evento → `Engine` incrementa a revisão → telas
  recarregam; resumos diários e conquistas são recalculados em lote (debounce).
- **Base TACO:** `data/raw/*.json` (fonte) → `scripts/build-taco.mjs` verifica SHA-256 e gera
  `public/data/taco.json` (148 KB). Valores "Tr"/não analisados = ausentes (nunca zero inventado).

## Motor de inteligência e Autopilot
`Engine.runAutopilot(trigger)` roda ao abrir o app, ao voltar para ele e a cada 15 min aberto.
Cada execução grava `AutopilotRun` (estado, resultado, justificativa, erro) — visível na central.

| Política | baixo risco | médio | alto |
|---|---|---|---|
| manual | executa | manual | manual |
| assistida (padrão) | executa | propõe | propõe |
| automática | executa | executa | **propõe** |

Propostas (`PendingAction`/`Proposal`) exigem aprovar/rejeitar. Medicamentos nunca são alterados.
Mudanças de meta usam médias semanais (nunca uma pesagem isolada).

## PWA e manutenção
- `public/sw.js` + `scripts/postbuild.mjs`: pré-cache **somente** dos arquivos do build, versão
  derivada do hash do conteúdo, limpeza de caches antigos, nenhuma resposta de terceiros em cache.
  O app nunca baixa nem executa código fora da própria origem.
- `dist/integrity.json`: SHA-256 de cada arquivo publicado. CSP aplicada no `index.html` do build.
- **Versionamento:** SemVer em `package.json` + `CHANGELOG.md`.
- **CI gratuito (GitHub Actions):** `ci.yml` (tipos, unitários, build, E2E, auditoria),
  `pages.yml` (publica só se tudo passar), `maintenance.yml` (segunda-feira: relatório de
  integridade da base, testes, vulnerabilidades e dependências em uma issue — sem merge,
  sem push, sem publicação), `dependabot.yml` (PRs separados para revisão humana).

## Limites da plataforma (PWA no iOS)
Sem HealthKit direto, widgets, Live Activities, App Intents nativos, GPS em segundo plano e
execução com o app fechado. Alternativas implementadas: Atalho/export.zip, URLs de ação,
`.ics` para alarmes, Autopilot "em dia" ao abrir. Ver o caminho nativo em INSTALLATION.md.
