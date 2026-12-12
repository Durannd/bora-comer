# O que é real, exemplo ou simulado

A regra do projeto: número real nunca é chamado de simulado, e dado de exemplo nunca aparece sem selo. Os caminhos abaixo ficam em `convex/`, salvo indicação.

## Três palavras, três sentidos

- **Real:** veio de uma fonte ou API de verdade.
- **Exemplo:** foi escrito por nós para a demo, porque a Bora Comer não existe. Vem de `seed.ts` e só vale para o negócio da demo.
- **Simulado:** o sistema fez de conta que executou, porque falta uma chave.

Um negócio novo começa vazio. Nenhum dado de exemplo entra nele.

## Inventário

| Item | Situação | Como vira real | Código |
|---|---|---|---|
| Avaliações do Google e do iFood na demo | Exemplo, com selo | Ligar Google Places ou Apify no negócio | `seed.ts`, `ingest/` |
| Comentários do Instagram | Real na conta @boracomer.demo | Já é real | `ingest/instagramComments.ts` |
| Concorrentes | Real com Firecrawl e Gemini; sem eles, exemplo | Com 3 reais, os de exemplo são arquivados | `theo.ts`, `lib/demoScope.ts` |
| Criadores locais | Real com Firecrawl e Gemini; sem eles, exemplo | Igual aos concorrentes | `parcerias.ts` |
| Fotos e vídeos da demo | Banco de imagens, com selo e crédito | O dono envia os dele | `lib/demoMedia.ts`, `public/demo-media/CREDITS.md` |
| Posts antigos da demo com resultado | Simulado, com selo | Saem do resumo com 5 posts reais medidos | `seed.ts`, `lib/metricsSource.ts` |
| Publicação no Instagram | Real com conta ligada; sem ela, simulada | Colar a chave em Ajustes | `posts.ts` |
| Números do Instagram | Real; sem permissão de insights, só curtidas e comentários | Token com `instagram_manage_insights` | `instagram.ts`, `lib/metricsSource.ts` |
| Medição nas IAs | Real com Gemini; a de exemplo só aparece antes da primeira medição | Tocar no botão da tela Presença nas IAs | `vera.ts`, `lib/demoExamples.ts` |
| Relatório e alertas por e-mail | Real com Resend; sem chave, ficam registrados como simulados | `RESEND_API_KEY` | `reports.ts`, `alerts.ts`, `lib/email.ts` |
| Botão que simula uma avaliação ruim | Exemplo, só na demo | O alerta real nasce da coleta | `alerts.ts` |
| Link de WhatsApp na demo | Os cliques são reais; o destino é uma página de exemplo | Telefone real no cadastro | `links.ts`, `app/r/` |
| Resposta aprovada | Fica registrada, mas não é enviada | Falta a integração oficial com Google e iFood | `signals.ts`, `lib/approve.ts` |

## Como a tela separa os números

`lib/metricsSource.ts` distingue três casos: sem conta ligada, com conta mas sem permissão para ler resultados, e com leitura completa. Números reais e simulados nunca são somados. Com 5 ou mais posts reais medidos, as conclusões usam só os reais.

## Permissões do Instagram

- **Login do Facebook:** `instagram_basic`, `instagram_content_publish`, `instagram_manage_insights` e `pages_read_engagement`.
- **Login do Instagram:** `instagram_business_basic`, `instagram_business_content_publish` e `instagram_business_manage_insights`.

Sem a permissão de insights, a API responde com o erro #10. O app mostra o aviso certo e usa só curtidas e comentários.
