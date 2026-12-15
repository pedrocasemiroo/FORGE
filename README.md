# FORGE — Personal Performance

App pessoal de nutrição, musculação, corrida e evolução corporal, em português, para iPhone.
Funciona **offline**, **sem conta**, **sem servidor** e com **custo operacional zero**.

**Abrir o app:** https://pedrocasemiroo.github.io/FORGE/ — no iPhone, abra no Safari e toque em
Compartilhar → Adicionar à Tela de Início.

> O FORGE não substitui nutricionista, educador físico ou médico. Ele nunca sugere, calcula
> ou altera doses de medicamentos. Dor no peito, desmaio, palpitações ou falta de ar anormal:
> pare e procure atendimento (SAMU 192).

## Por que é uma PWA (e não um app Swift nativo)

Os requisitos pediam Swift/SwiftUI + HealthKit, mas também pediam para **verificar o ambiente**.
Compilar e assinar apps iOS exige macOS com Xcode; este projeto foi desenvolvido em Linux
(e o usuário usa Windows), onde isso é impossível. Por isso a entrega principal é uma
**Progressive Web App** completa, instalável na Tela de Início do iPhone pelo Safari.
O caminho nativo, a assinatura gratuita e a renovação a cada 7 dias estão explicados em
[INSTALLATION.md](INSTALLATION.md#caminho-nativo-swift--healthkit).

## O que tem

| Área | Destaques |
|---|---|
| **Hoje** | Saudação, dia X/60 e fase da jornada, anel de calorias, macros e fibras, próxima refeição, água rápida, treino/corrida do dia, checklist de medicamentos/suplementos, sono/fome/energia/passos, recuperação, lembretes, Briefing da manhã e Revisão da noite |
| **Nutrição** | Base **TACO 4ª ed.** (597 alimentos) + medidas caseiras **IBGE/POF**, busca com sinônimos, favoritos e frequentes, código de barras (Open Food Facts, opcional), registro assistido por foto, cadastro pelo rótulo, receitas originais com nutrientes, cardápio semanal, "O que posso comer agora?", dieta adaptativa (sem jejum/compensação), despensa com baixa automática, lista de compras com WhatsApp e preços reais informados por você |
| **Treino** | Plano iniciante 5×/semana (A–E), 31 exercícios com instruções, séries/reps/carga/RIR, dupla progressão, bloqueio de progressão por dor, cronômetro de descanso com voz e vibração, substituições, recordes e 1RM estimado, deload sob aprovação, reorganização de treinos perdidos |
| **Corrida** | Programa de 8 semanas caminhada/corrida, GPS ao vivo com intervalos, voz, parciais e traçado offline, esteira, registro manual, teste da fala, sintomas e alertas de segurança (inclui Concerta), progressão adaptativa |
| **Evolução** | Peso com média móvel e **previsão com faixa de incerteza** (só com dados suficientes), consistência, calorias/proteína/água, força, corrida, medidas, fotos privadas com comparação, conquistas reais, revisão semanal com aprovar/rejeitar, relatórios diário/semanal/mensal/60 dias em **PDF e CSV** separando fatos, estimativas e recomendações |
| **Perfil** | Dados e metas com cálculo transparente (Mifflin-St Jeor), rotina e horários das refeições, medicamentos/suplementos (só lembretes), notificações + exportação **.ics** para alarmes nativos, **FORGE Autopilot** (14 tarefas, modos manual/assistida/automática), memória local editável, Apple Saúde (Atalho + export.zip), bloqueio por PIN/Face ID, backup criptografado, CSV, instantâneos, integridade, exclusão total, diagnóstico |
| **FORGE AI** | Assistente local por regras (texto e voz nativa do iOS): "comi 2 ovos no café", "bebi 500 ml", "peso 79,4", "o que posso comer agora?", "iniciar corrida"… Sempre confirma antes de gravar dados importantes |

## Começo rápido

```bash
npm ci
npm run dev          # desenvolvimento em http://localhost:5173
npm run build        # gera dist/ (verifica checksums da base TACO, tipos e CSP)
npm run preview      # serve dist/ em http://localhost:4173
npm run check        # tipos + testes unitários + build + E2E
```

Instalação no iPhone: veja [INSTALLATION.md](INSTALLATION.md).

## Documentação

- [INSTALLATION.md](INSTALLATION.md) — hospedagem gratuita, instalação no iPhone, Atalho do Apple Saúde, alarmes no Calendário, caminho nativo
- [ARCHITECTURE.md](ARCHITECTURE.md) — camadas, dados, motor de inteligência, Autopilot, manutenção
- [PRIVACY.md](PRIVACY.md) — o que fica no aparelho, o que (opcionalmente) sai, segurança
- [TESTING.md](TESTING.md) — como testar e o que é coberto
- [PROGRESS.md](PROGRESS.md) — implementado, testado, pendente e limitações
- [CHANGELOG.md](CHANGELOG.md)

## Fontes de dados e licenças

- **TACO 4ª ed.** — NEPA/UNICAMP. Reprodução permitida citando a fonte. Dados obtidos de
  `brolesi/taco` (MIT) via `ianhudsonai/taco-br-mcp` (MIT), verificados por SHA-256 em `data/raw/SHA256SUMS`.
- **Medidas caseiras** — IBGE, Pesquisa de Orçamentos Familiares 2008-2009.
- **Open Food Facts** (opcional) — ODbL. **Open-Meteo** (opcional) — CC BY 4.0.
- Código: Preact (MIT). Receitas, exercícios e programas de treino/corrida são textos originais.
