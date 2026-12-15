# Testes

```bash
npm run typecheck    # TypeScript estrito
npm test             # Vitest: 91 testes unitários e de integração (IndexedDB simulado)
npm run build        # inclui verificação dos checksums da base TACO
npm run test:e2e     # Playwright (Chromium, perfil iPhone 13): 12 fluxos no app compilado
npm run check        # tudo acima, em sequência
npm run maintenance  # relatório de manutenção (integridade, testes, vulnerabilidades, dependências)
```

Na CI, os navegadores são instalados com `npx playwright install --with-deps chromium`.

## Cobertura

**Unitários/integração (`tests/`)**
- Nutrição: Mifflin-St Jeor (1804 kcal para o perfil informado), metas, piso no basal, hidratação
  progressiva, restante e redistribuição (sem refeição zerada), mensagens sem jejum/compensação, unidades.
- Treino: plano A–E, dupla progressão, dor bloqueia progressão, recuperação, estagnação, deload,
  treinos perdidos (inclusive antes do início do plano).
- Corrida: 8 semanas progressivas, avançar/repetir/recuar, sintomas, filtro de GPS, esteira.
- Inteligência: previsões (recusa com poucos dados, intervalo de incerteza), revisão semanal,
  jornada, despensa/compras, lembretes (silêncio, limite, ICS), FORGE AI (comandos em português),
  importação do Apple Saúde (XML, agregação, deduplicação, payload inválido), Autopilot (política,
  agendamento), memória.
- Persistência: fluxos integrados no IndexedDB, backup com/sem senha, checksum adulterado,
  senha errada, restauração, CSV com neutralização de fórmulas, integridade, banco mais novo,
  hash de PIN.

**E2E (`e2e/flows.spec.ts`)** — sem erros de console permitidos:
onboarding; busca TACO + porção + diário; água/desfazer/medicamento; FORGE AI; treino completo
com série, descanso e recordes; corrida na esteira; importação via URL do Atalho com deduplicação;
payload malicioso recusado; backup → apagar tudo → restaurar; bloqueio por PIN; **funcionamento
offline**; todas as telas abrem sem `NaN`/`undefined`.

## Testes manuais no iPhone (não automatizáveis aqui)
- Instalação na Tela de Início, notificações (iOS 16.4+), Face ID (WebAuthn).
- GPS real na rua, voz (Siri/ditado) e vibração.
- Câmera para código de barras/fotos; import do `exportar.zip` real.
