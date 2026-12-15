# Privacidade e segurança

## Princípios
- **Local primeiro:** todos os dados (refeições, peso, medidas, fotos, treinos, corridas, sono,
  medicamentos, memória) ficam no IndexedDB do próprio aparelho. Não há conta, servidor,
  nuvem, publicidade, rastreadores nem telemetria.
- **Nada de saúde sai do aparelho.** As únicas conexões externas são opcionais, desligadas por
  padrão e explicadas na tela antes de ativar.

## Conexões externas (opcionais)

| Serviço | Quando | O que é enviado | O que **não** é enviado |
|---|---|---|---|
| Open Food Facts | você busca um código de barras ou nome de produto | o código EAN ou o termo pesquisado | nada pessoal ou de saúde |
| Open-Meteo | clima no briefing, se ativado | latitude/longitude arredondadas a 2 casas (~1 km) | nada pessoal ou de saúde |
| Hospedagem (ex.: GitHub Pages) | ao abrir/atualizar o app | requisição normal dos arquivos do app | nenhum dado do app (o site é estático) |
| WhatsApp | só se você tocar em "WhatsApp" na lista de compras | o texto da lista, pelo app WhatsApp | — |

A política de segurança de conteúdo (CSP) do app só permite conexões com a própria origem e
essas duas APIs.

## Proteções
- **Bloqueio do app:** PIN armazenado como hash PBKDF2-SHA256 (200 mil iterações, sal aleatório);
  Face ID/Touch ID via chave de acesso local (WebAuthn, autenticador da plataforma).
  Bloqueio automático após inatividade e espera progressiva após 5 PINs errados.
  O bloqueio protege a **interface**; a criptografia dos dados em repouso é a do iOS
  (protegida pelo código do iPhone).
- **Backup criptografado:** AES-256-GCM com chave derivada por PBKDF2 (310 mil iterações).
  Todo backup leva checksum SHA-256, verificado antes de restaurar.
- **Fotos:** comprimidas no aparelho com remoção de metadados EXIF (inclusive localização).
- **Logs:** apenas códigos técnicos; textos com números de peso/kcal/ml, nomes de medicamentos
  ou senhas são automaticamente omitidos. Logs nunca entram no backup.
- **Importações** (Atalho, export.zip, backup): validação estrita de formato e faixas plausíveis;
  dados inválidos são recusados sem alterar nada.
- **CSV:** células que começariam fórmulas (`=`, `+`, `-`, `@`) são neutralizadas.
- **Medicamentos:** o app só lembra horários cadastrados por você; nenhum modo de autonomia
  altera esta área.

## Seus controles
- Ver/editar/desativar/apagar a memória aprendida (*Perfil → Memória*).
- Exportar tudo (JSON, com ou sem senha) e qualquer tabela em CSV (*Perfil → Dados*).
- Apagar todos os dados e instantâneos do aparelho, com dupla confirmação.
- Desativar cada tarefa do Autopilot individualmente.

## Limitações conhecidas
- Se o iPhone apagar os dados de sites (falta de espaço, "Limpar histórico e dados"), os dados
  somem — por isso o backup periódico. O app solicita armazenamento persistente quando suportado.
- Quem souber o código do iPhone e o PIN do FORGE tem acesso aos dados.
