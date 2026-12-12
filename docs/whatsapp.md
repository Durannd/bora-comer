# Ravi no WhatsApp

O WhatsApp é mais um canal do mesmo Assistente do site, pela API oficial da Meta (WhatsApp Cloud API). Um número só atende todos os negócios. O núcleo é o mesmo do [Telegram](telegram.md).

## Como funciona

- **Quem é quem.** O telefone de quem escreve é procurado no cadastro da Equipe. Número desconhecido recebe só um aviso curto. Quem está em mais de um negócio escolhe em uma lista e pode escrever "trocar negócio" depois.
- **O que entende.** Texto, áudio (transcrito), fotos e vídeos. A mídia vai para a biblioteca do negócio.
- **O que faz.** Responde com os dados do negócio. Ações chegam com os botões Confirmar e Cancelar, e a prévia do post chega com o botão de aprovar.
- **Limites.** São 20 mensagens a cada 10 minutos por telefone, mais o limite diário do negócio.
- **Janela de 24 horas.** A Meta só permite mensagem livre até 24 horas depois da última mensagem da pessoa. Fora disso, o aviso sai por um modelo aprovado (`WHATSAPP_TEMPLATE_RESUMO`), se houver, ou por e-mail.

## Configurar

Grave no Convex com `npx convex env set NOME valor`:

| Variável | O que é |
|---|---|
| `WHATSAPP_TOKEN` | Token com a permissão `whatsapp_business_messaging` |
| `WHATSAPP_PHONE_NUMBER_ID` | Id do número no painel da Meta (não é o telefone) |
| `WHATSAPP_VERIFY_TOKEN` | Segredo criado por você, repetido no painel da Meta |
| `WHATSAPP_APP_SECRET` | Segredo do app, que confere a assinatura das mensagens |
| `WHATSAPP_TEMPLATE_RESUMO` | Opcional. Nome do modelo aprovado pela Meta |
| `WHATSAPP_TEMPLATE_LANG` | Opcional. Idioma do modelo (padrão `pt_BR`) |

Sem as quatro primeiras, o webhook responde 404 e nada é enviado.

No painel da Meta, em **WhatsApp → Configuração**, use a URL `https://<seu-deployment>.convex.site/whatsapp/webhook`, o mesmo token de verificação, e assine o campo **messages**.

## Testar com o número de teste da Meta

1. Adicione o seu celular à lista de destinatários do número de teste.
2. No site, cadastre o mesmo telefone em **Ajustes → Equipe**.
3. Mande "oi" do celular. Essa primeira mensagem abre a janela de 24 horas.

O número de teste só fala com telefones dessa lista. Para atender clientes de verdade, é preciso ligar um número próprio.

## Código

| Arquivo | Papel |
|---|---|
| `convex/whatsappHttp.ts` | Recebe o webhook e confere a assinatura |
| `convex/lib/whatsapp.ts` | Lê as mensagens e monta as respostas |
| `convex/whatsapp.ts` | Guarda as mensagens e a janela de 24 horas |
| `convex/channels/whatsapp.ts` | Envia para a Meta e baixa a mídia |
| `convex/messaging.ts` | Núcleo comum: fila, Assistente, confirmação, prévia e avisos |
