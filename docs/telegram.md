# Ravi no Telegram

O copiloto no Telegram funciona igual ao do WhatsApp. A conversa é a mesma do app, com fila para mensagens seguidas, botões de confirmação (o 2º toque vale para ações irreversíveis), prévia de post com Aprovar e publicar / Editar / Rejeitar, mídia que entra na biblioteca, áudio transcrito, avisos e resumo diário. O WhatsApp e o Telegram são dois adaptadores do mesmo núcleo.

## Arquitetura

| Arquivo | Papel |
| --- | --- |
| `convex/lib/messaging/types.ts` | Evento normalizado, saída normalizada, limites e janela por provedor |
| `convex/lib/messaging/core.ts` | Núcleo puro: roteamento do evento, textos, confirmação, resposta, prévia |
| `convex/lib/messaging/telegram.ts` | Telegram puro: parse do update, segredo, HTML escapado, payloads, código de vínculo, contato |
| `convex/lib/messaging/whatsapp.ts` | WhatsApp puro: linha do webhook → evento, saída → Graph API |
| `convex/channels/provider.ts` | Interface `MessagingProvider` (send, download, typing, acknowledge, identity) |
| `convex/channels/{whatsapp,telegram}.ts` | Rede de cada provedor |
| `convex/messaging.ts` | Núcleo com banco: ingestão, fila, copiloto, confirmação, prévia, avisos, canal preferido |
| `convex/telegram.ts` | Vínculo (código e contato), `/sair`, Ajustes, `setupWebhook` |
| `convex/telegramHttp.ts` | `POST /telegram/webhook` |
| `convex/whatsapp.ts` | Adaptador WhatsApp (ingestão, janela de 24 h, registro e status de entrega) |

## Variáveis de ambiente (Convex)

| Variável | O que é |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Token do @BotFather (`123456:ABC...`). Nunca vai para log nem para o banco. |
| `TELEGRAM_WEBHOOK_SECRET` | Segredo do webhook: de 1 a 256 caracteres, só `A-Z a-z 0-9 _ -`. Gere com `openssl rand -hex 32`. |
| `TELEGRAM_BOT_USERNAME` | @ do bot (com ou sem `@`), usado no link `t.me/<bot>?start=<código>` de Ajustes. |

Sem o token ou o segredo, a rota responde 404 e nada sai (os envios ficam registrados como `desligado`). Sem o username, Ajustes mostra "não configurado".

## Setup

1. No @BotFather: `/newbot`. Anote o token e o @.
2. No Convex:
   ```bash
   npx convex env set TELEGRAM_BOT_TOKEN '<token>'
   npx convex env set TELEGRAM_WEBHOOK_SECRET "$(openssl rand -hex 32)"
   npx convex env set TELEGRAM_BOT_USERNAME '<bot>'
   ```
3. Registre o webhook (usa as envs e o `CONVEX_SITE_URL`, aceita só `message` e `callback_query` e descarta updates pendentes):
   ```bash
   npx convex run telegram:setupWebhook
   ```
   Para fazer à mão:
   ```
   https://api.telegram.org/bot<TOKEN>/setWebhook?url=<CONVEX_SITE>/telegram/webhook&secret_token=<SECRET>&allowed_updates=["message","callback_query"]
   ```
   Para conferir: `https://api.telegram.org/bot<TOKEN>/getWebhookInfo`.
4. No app, abra Ajustes → Meu negócio → Autonomia e avisos → **Conectar Telegram**. Leia o QR ou toque em "Abrir no Telegram" e depois em Iniciar. A conta demo também consegue se vincular assim.

## Identidade

O Telegram não informa o telefone. A conta (`from.id`) só é reconhecida por um destes caminhos:

- **Código de Ajustes.** O código é de uso único, vale 15 min, fica ligado à membership e ao usuário, e o banco guarda só o SHA-256 dele. Gerar um novo código invalida o anterior, com limite de 5 códigos a cada 15 min. Depois de 5 tentativas erradas de `/start`, a conta fica travada por 10 min. Uma conta do Telegram pertence a uma pessoa só: se outro usuário fizer o vínculo, as ligações antigas caem.
- **Contato compartilhado.** Quando a pessoa manda `/start` sem código, o bot mostra o botão "Compartilhar meu número". O contato só vale se `contact.user_id === from.id` (é o próprio número) e se o telefone bater com `memberships.phone`, com a mesma normalização do Zap (inclusive o nono dígito).
- **Sem vínculo.** A conta recebe só a mensagem fixa de "não reconhecido", uma vez por dia.
- **Revalidação.** Papel e capacidade são conferidos de novo a cada passo.
- **Desvincular.** `/sair` no bot ou "Desconectar" em Ajustes.

## Segurança do webhook

- O header `X-Telegram-Bot-Api-Secret-Token` é comparado em tempo constante e conferido antes de ler o corpo.
- Mensagens são deduplicadas pelo `update_id`. Há um rate limit de 20 mensagens a cada 10 min por conta.
- **Anti-replay:** mensagens com `date` de mais de 5 min atrás são ignoradas. Um clique de botão não tem hora própria (a data é a da mensagem do bot), então ele vale pelo `update_id` e pela revalidação no banco (ação já resolvida, 2º toque em até 10 min).
- Só chat privado: updates de grupo, de canal ou de outro bot são ignorados.
- O texto sai em `parse_mode: HTML` com tudo escapado. Só as nossas `<b>`, `<i>` e `<s>` viram tag. Se o Telegram recusar a formatação, a mensagem é reenviada sem ela.
- O download da mídia passa por `getFile` e confere o tamanho antes de baixar. O caminho do arquivo é validado e o token nunca aparece em mensagens de erro.

## Canal dos avisos

Avisos, resumo diário e prévias vão para `ownerPrefs.noticeChannel`, que a pessoa escolhe em Ajustes ou com a ferramenta `definir_canal` ("me avisa pelo Telegram"). Sem escolha, vão pelo último canal usado e, se a pessoa só tiver um, por esse. Os canais configurados têm preferência.

O Telegram não tem a janela de 24 h do WhatsApp.

## Limites

| | WhatsApp | Telegram |
| --- | --- | --- |
| Janela de envio | 24 h (fora dela, template ou e-mail) | nenhuma |
| Vídeo enviado | 16 MB | 20 MB por URL (50 MB só por upload multipart, que não fazemos) |
| Mídia recebida | 14 MB (teto da Nina) | 14 MB (o bot baixa até 20 MB) |
| Botões | 3, título de 20 caracteres | até 8, `callback_data` ≤ 64 bytes |
| Carrossel | uma imagem por mensagem | álbum `sendMediaGroup` (2 a 10) |

Os ids de botão (`ok:<id>`, `fin:<id>`...) têm no máximo 36 bytes, então não precisam de tabela de ids curtos. O teste `messaging-lib` confere isso.

Vídeo acima do limite sai como link.
