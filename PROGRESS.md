# Progresso

Estado em 15/12/2026 — versão 1.0.0.

## Decisão de plataforma
Ambiente de desenvolvimento Linux (usuário em Windows): Swift/Xcode indisponíveis → entregue uma
PWA completa; caminho nativo documentado em INSTALLATION.md. Nenhuma integração foi inventada.

## Implementado e testado
- [x] Perfil do Pedro (19 anos, 175 cm, 80 → 74 kg, recomposição, ciclo de 60 dias), rotina e horários
- [x] Metas: Mifflin-St Jeor (1804 kcal), gasto com treino, déficit seguro, macros, fibras, água progressiva
- [x] Base TACO 4ª ed. (597) + medidas IBGE, busca, favoritos, frequentes, código de barras (OFF opcional), cadastro por rótulo, foto assistida
- [x] Diário por refeição, edição/exclusão/desfazer, valores incertos sinalizados
- [x] Dieta adaptativa, "O que posso comer agora?", cardápio semanal, receitas originais, substitutos
- [x] Despensa com baixa automática, lista de compras (cardápio − despensa + estoque baixo), WhatsApp, preços reais
- [x] Musculação 5× iniciante, 31 exercícios, sessão com séries/RIR/dor, descanso, progressão, recordes, deload, treinos perdidos
- [x] Corrida 8 semanas, GPS ao vivo com voz e parciais, esteira, manual, teste da fala, sintomas, adaptação
- [x] Fome/saciedade/doce, energia/estresse/ansiedade/dor muscular, sono, passos
- [x] Medicamentos (Concerta 08:00, Mirtazapina 20:00, sem dose) e suplementos — só lembretes
- [x] Evolução: peso + média + previsão com incerteza, medidas, fotos privadas, força, corrida, consistência, conquistas
- [x] Revisão semanal com propostas aprovar/rejeitar; relatórios diário/semanal/mensal/60 dias, PDF e CSV
- [x] Jornada 60 dias (4 fases), Morning Briefing, Revisão noturna
- [x] FORGE AI (texto e voz nativa), FORGE Autopilot (14 tarefas, 3 modos, histórico, erros, pausar/desativar)
- [x] Lembretes contextuais com horário silencioso e limite; exportação .ics
- [x] Apple Saúde via Atalho (URL) e export.zip, com deduplicação
- [x] Memória local visível/editável/desativável/apagável
- [x] Segurança: PIN/Face ID, backup AES-256-GCM, checksum, instantâneos, integridade, exclusão total, logs sem dados sensíveis
- [x] PWA offline, service worker versionado, CSP, manifesto com atalhos, tema escuro/claro/sistema, Dynamic Type
- [x] CI (tipos, 91 unitários, build, 12 E2E, auditoria), Pages, manutenção semanal, Dependabot — 0 vulnerabilidades

## Pendente / próximos passos
- [ ] Publicar o repositório e ativar o GitHub Pages (requer sua conta — não feito sem autorização)
- [ ] Validação em iPhone real (GPS, Face ID, notificações, câmera, export.zip real)
- [ ] Hábitos personalizados com tela própria (hoje os hábitos padrão entram na consistência diária)
- [ ] Versão nativa (requer Mac): HealthKit, widgets, Live Activities, App Intents

## Limitações conhecidas (honestas)
- Sem HealthKit direto, widgets, Live Activities, Siri nativa, Apple Watch nativo (limite de PWA).
- GPS só com app aberto e tela ligada; notificações com app fechado dependem do iOS (use .ics).
- Reconhecimento de alimentos por foto é manual assistido (sem serviço de visão pago).
- FORGE AI é por regras locais, não um modelo de linguagem.
- TBCA e USDA avaliadas e não incluídas (licença/adequação); preços de mercado não são estimados.
- Percentual de gordura só quando medido por você, com método informado.
