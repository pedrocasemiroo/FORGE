# Instalação

## 1. Hospedar gratuitamente

O FORGE é um site estático (pasta `dist/`). Precisa de **HTTPS** para service worker,
câmera, GPS, notificações e Face ID. Opções sem custo:

### GitHub Pages (automatizado)
1. Crie um repositório no GitHub e envie este projeto.
2. *Settings → Pages → Source: GitHub Actions*.
3. A cada push na `main`, o workflow `pages.yml` roda **todos os testes** e só então publica.
4. Endereço: `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.

> Repositórios públicos expõem apenas o **código** (nenhum dado seu sai do iPhone).
> Pages em repositório privado depende do plano do GitHub.

### Alternativas
Cloudflare Pages, Netlify ou Vercel (planos gratuitos): comando de build `npm run build`, pasta `dist`.

### Só na rede de casa (sem publicar)
`npm run build && npx vite preview --host` e acesse pelo IP do computador. Sem HTTPS,
o iPhone não instala o service worker nem permite câmera/GPS — útil apenas para testar.

## 2. Instalar no iPhone

1. Abra o endereço no **Safari**.
2. Toque em **Compartilhar** → **Adicionar à Tela de Início** → **Adicionar**.
3. Abra o FORGE pelo ícone (tela cheia, offline).
4. Em *Perfil → Notificações*, ative as notificações (iOS 16.4+, só no app instalado).
5. Em *Perfil → Privacidade e segurança*, crie um PIN e, se quiser, ative Face ID.
6. Em *Perfil → Dados*, exporte um backup com senha e guarde no app Arquivos/iCloud Drive.

**Atualizações:** novas versões são baixadas em segundo plano e aplicadas na próxima abertura.
Antes de qualquer migração do banco, um instantâneo dos dados é criado automaticamente.

## 3. Alarmes confiáveis (Calendário)

Apps web não garantem notificações com o app fechado. Em *Perfil → Notificações →
Exportar lembretes (.ics)*, abra o arquivo no iPhone e toque em **Adicionar Todos**:
os horários de refeições, água, treino e medicamentos viram alertas nativos do Calendário.

## 4. Apple Saúde

Apps web não acessam o HealthKit. Dois caminhos gratuitos:

### Atalho diário (recomendado)
No app **Atalhos** → *Automação* → *Hora do dia* (ex.: 21:00):
1. *Buscar Amostras de Saúde*: Passos (hoje, soma), Sono (ontem), Peso (mais recente), Energia Ativa (hoje, soma).
2. *Dicionário* no formato:
   ```json
   { "v": 1, "steps": { "2026-01-10": 8432 }, "sleep": { "2026-01-10": 7.2 },
     "weight": [{ "date": "2026-01-10", "kg": 79.6 }], "activeKcal": { "2026-01-10": 420 } }
   ```
   Campos aceitos: `steps`, `sleep` (horas), `weight`, `activeKcal`, `distanceM`, `water` (ml), `restingHr`.
3. *Obter Texto do Dicionário* → *Codificar em Base64*.
4. *Abrir URL*: `https://SEU-ENDERECO/#/importar?d=` + texto codificado.

O FORGE valida cada valor (faixas plausíveis), deduplica e atualiza os dias. Em
*Perfil → Apple Saúde* há um campo para colar e testar o JSON.

### Histórico completo
App Saúde → foto do perfil → **Exportar Todos os Dados de Saúde** → salve o `exportar.zip` →
*Perfil → Apple Saúde → Selecionar export.zip*. Processado no aparelho, em streaming.

## 5. Atalhos de tela de início e voz

O manifesto define ações rápidas e URLs que funcionam no app **Atalhos** e com a Siri
(depois de criar um atalho chamado, por exemplo, "Água FORGE", basta dizer "E aí Siri, Água FORGE"):

| Ação | URL |
|---|---|
| +250 ml de água | `#/hoje?agua=250` |
| Registrar refeição | `#/hoje?acao=refeicao` |
| Falar com o FORGE AI | `#/hoje?acao=voz` |
| Registro rápido | `#/hoje?acao=registro` |

## Caminho nativo (Swift + HealthKit)

Para recursos que só um app nativo tem (HealthKit direto, widgets, Live Activities,
App Intents/Siri nativos, GPS em segundo plano, notificações locais garantidas):

**Requisitos:** um Mac com Xcode (não existe compilação oficial de apps iOS no Windows ou Linux;
Macs na nuvem são pagos). Apple ID gratuito.

**Assinatura gratuita (Personal Team):**
- Xcode → *Settings → Accounts* → adicione seu Apple ID → selecione o *Personal Team* no projeto.
- Conecte o iPhone por cabo, ative o *Modo de Desenvolvedor* (Ajustes → Privacidade e Segurança).
- O perfil gratuito **expira em 7 dias**: o app para de abrir e precisa ser reinstalado pelo Xcode
  (os dados locais permanecem se o app não for apagado). Limite de 3 apps por aparelho;
  algumas capacidades (ex.: push remoto, alguns *entitlements*) não ficam disponíveis.
- HealthKit funciona com o Personal Team.
- Programa de Desenvolvedor pago (US$ 99/ano) estende a validade para 1 ano e libera TestFlight —
  **não** é usado neste projeto (custo zero).

**Mapeamento da arquitetura** (o núcleo foi escrito para ser portado):

| PWA | Nativo |
|---|---|
| `src/core/*` (TypeScript puro, sem DOM) | Swift `Domain` (structs + funções puras), mesmos testes como XCTest |
| IndexedDB + migrações (`src/data/db.ts`) | SwiftData com `VersionedSchema`/`SchemaMigrationPlan` |
| `healthSync.ts` (Atalho/export) | `HKHealthStore` + `HKObserverQuery`/`HKAnchoredObjectQuery` |
| Lembretes + `.ics` | `UNUserNotificationCenter` (notificações locais) |
| `RouteTracker` (GPS em primeiro plano) | `CLLocationManager` com background location + `HKWorkoutSession` |
| Web Speech API | `SFSpeechRecognizer` + `AVSpeechSynthesizer`, App Intents |
| WebAuthn como trava | `LocalAuthentication` (Face ID) + Data Protection |
| Autopilot ao abrir/intervalo | `BGTaskScheduler` (execução eventual em segundo plano) |
| — | WidgetKit, ActivityKit (Live Activities) |
