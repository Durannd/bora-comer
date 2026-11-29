# Mocks e simulações: inventário (frente M1, 29/11/2026)

O que é simulado ou de exemplo no Boca a Boca, se isso se justifica e qual é a fonte real.
Regra: nenhum número real chamado de simulado, nenhum simulado sem rótulo, e o motivo do rótulo tem de ser o verdadeiro.

## Por que as analytics da demo apareciam como "simuladas"

Testado contra a Graph API com o token do Convex DEV (conta @boracomer.demo, 7 mídias, 0 seguidores):

1. **O token não tem permissão de insights.** `/me/permissions` lista `instagram_basic`, `instagram_content_publish`,
   `instagram_manage_comments`, `instagram_manage_messages`, `ads_*` e `public_profile`. Faltam **`instagram_manage_insights`**
   e **`pages_read_engagement`**. Por isso todo `/{ig-user}/insights` e `/{media}/insights` responde
   `(#10) Application does not have permission for this action`. Publicar funciona, mas ler alcance, salvamentos e visualizações não.
   O token de produção não foi conferido (não tive acesso de leitura a prod). Se for o mesmo token, o problema é o mesmo.
2. **O card misturava o histórico de exemplo com os posts reais.** O seed cria 6 posts "publicados" fictícios com
   `metrics.source = "simulado"`. O único post real do DEV (`igMediaId` 18113954555267484) ficava sem `metrics`:
   `collectMetrics` desistia em silêncio no erro #10, e o `saveSnapshot` só gravava posts que tinham insights.
   Resultado: 6 de 6 posts medidos eram simulados, e o card dizia "Instagram não conectado", o que era falso.
3. **A demo não é "sempre simulada" de propósito.** `hasInstagram` e `instagramCreds` já usavam
   `IG_ACCESS_TOKEN`/`IG_USER_ID` para o tenant demo, o cron diário `instagram-analytics` já roda `instagram.sync`,
   e o snapshot é gravado (sem alcance, com o aviso de permissão).

### O que mudou

- `convex/lib/metricsSource.ts` (com testes): `igStatus` separa não conectado, conectado sem insights e real.
  `summarizeLearnings` separa o bloco real do simulado (nunca somados nem comparados juntos) e tira as conclusões só dos
  posts reais quando há 5 ou mais. O simulado fica como complemento rotulado até lá.
- Curtidas e comentários reais (`like_count`/`comments_count`, que só exigem `instagram_basic`) agora são gravados em
  `posts.igBasic`, tanto pelo sync quanto pelo `collectMetrics`. Ficam fora de `metrics` porque não trazem alcance.
- O card "O que aprendemos" ganhou um bloco **REAL · @conta**, e o selo SIMULADO só aparece no histórico de demonstração,
  com o motivo verdadeiro.
- `post-details`: mostra curtidas e comentários reais, "métricas reais do Instagram" ou
  "post de demonstração, não foi ao Instagram". Passou a mostrar `views` quando houver.
- Sync: o erro #10 vira um aviso claro da permissão que falta, e o sync para de bater mídia por mídia.
  O painel mostra "—" no alcance por formato quando não há insights (antes mostrava 0). Os insights da conta pedem também
  `views` (substituto de `impressions`), numa chamada separada para não derrubar o alcance. O rótulo "sem permissão" só aparece
  quando a API devolveu o erro #10.
- Cliques no WhatsApp de post real não aparecem mais como 0 "real" (o Instagram não mede): vale o link rastreado.
- Dossiê: sem insights, o dossiê não cita alcance 0 como dado real.
- Nina: as conclusões do histórico simulado vão rotuladas como palpite, e não como "o que já funcionou neste perfil".
- Copiloto: o motivo do "simulado" vem do status. Inclui `instagram_real` (curtidas e comentários) e os cliques reais do link.
- Textos de publicação ("na demo é simulado") passam a depender de `hasInstagram` e não de `isDemo`, porque a demo publica de verdade.

### Métricas válidas (doc da Meta, nov/2026)

- Mídia (FEED/REELS): `reach, likes, comments, saved, shares, total_interactions, views`.
  `impressions` está descontinuado (mídia após 02/07/2024), e `plays`/`video_views` foram substituídos por `views`.
- Conta: `reach, accounts_engaged, total_interactions, views` (`metric_type=total_value`).
  `follower_count` só vale com 100 ou mais seguidores. Usamos o campo `followers_count`.
- Permissões necessárias:
  - Facebook Login (token EAA…): `instagram_basic`, `instagram_manage_insights` e `pages_read_engagement`
    (mais `ads_*` se houver papel no Business Manager).
  - Instagram Login (IGAA…): `instagram_business_basic` e `instagram_business_manage_insights`.

## Inventário

| # | Item | Onde | Legítimo / indevido | Fonte real | Status |
|---|------|------|---------------------|------------|--------|
| 1 | Card "O que aprendemos" dizia "métricas simuladas (Instagram não conectado)" com o IG conectado | `components/app/learnings-card.tsx`, `convex/posts.ts` (`learningsForData`) | **Indevido** | posts com `igMediaId` + Graph API | **Corrigido**: blocos real e simulado separados, motivo verdadeiro |
| 2 | Métricas de post real descartadas sem insights (curtidas e comentários reais perdidos) | `convex/posts.ts` (`collectMetrics`), `convex/instagram.ts` (`saveSnapshot`) | **Indevido** | `/{media}?fields=like_count,comments_count` | **Corrigido**: `posts.igBasic` |
| 3 | Token sem `instagram_manage_insights` / `pages_read_engagement`, então alcance, salvamentos e views não chegam | env `IG_ACCESS_TOKEN` (Convex) | **Indevido** (configuração) | novo token com as permissões | **Pendente (ops)**: regerar o token |
| 4 | Aviso do sync dizia "antigos, de álbum ou sem permissão" para o erro #10 | `convex/instagram.ts` | Indevido (vago) | código do erro | **Corrigido** |
| 5 | Alcance por formato "0 alcance" sem insights (zero apresentado como real) | `components/app/instagram-panel.tsx` | **Indevido** | — | **Corrigido** ("—") |
| 6 | Dossiê citava "alcance médio 0" como fato real | `convex/lib/dossie.ts` | **Indevido** | — | **Corrigido** |
| 7 | Nina tratava as conclusões do histórico simulado como "o que já funcionou neste perfil" | `convex/nina.ts` | **Indevido** | posts reais | **Corrigido** (rotulado) |
| 8 | "Publicando agora (na demo é simulado)" com a demo publicando de verdade | `convex/posts.ts` (`approveWithChoice`), `convex/messaging.ts` | **Indevido** | `hasInstagram` | **Corrigido** |
| 9 | Copiloto: aviso "Instagram não conectado" fixo para métricas simuladas | `convex/copilot.ts`, `convex/lib/copilot.ts` | **Indevido** | `igStatus` | **Corrigido** |
| 10 | 6 posts "publicados" de histórico com métricas simuladas no seed | `convex/seed.ts` (HISTORY) | Legítimo como exemplo (rotulado "Histórico de demonstração"), mas poluía o real | posts reais da conta | **Mantido** como complemento rotulado. Some do card com 5+ posts reais |
| 11 | Publicação simulada sem Instagram + métricas `simulateMetrics` em 15 s | `convex/posts.ts` (`publish`, `collectMetrics`) | Legítimo (só sem credencial, rotulado) | Graph API | Ok |
| 12 | `integrationStatusList`: Instagram `connected` só olha a env global, e a nota não fala de insights | `convex/integrations.ts:33` | Parcial (não vê a chave do cliente nem a falta de insights) | `hasInstagram` + snapshot | **Pendente** (baixo): passar por negócio |
| 13 | GBP e iFood Merchant com `connected: false` fixo | `convex/integrations.ts:39-40` | Legítimo (não existe OAuth implementado) | OAuth GBP / iFood Merchant | Pendente (alto esforço, pós-hack) |
| 14 | `aprovar_resposta` só marca a resposta como aprovada (não publica no Google/iFood) | `convex/copilot.ts:789`, `convex/lib/approve.ts` | Legítimo enquanto não houver GBP (a resposta é copiada pelo dono) | GBP `reviews.reply` | Pendente (depende do 13) |
| 15 | Comentários do Instagram da demo não são coletados no cron (`ingestAll` pula `isDemo`) | `convex/scheduled.ts:101` | Discutível: o token tem `instagram_manage_comments` e a coleta manual funciona | `ingest/instagramComments.ts` | Pendente (decisão de produto: custo e ruído) |
| 16 | Avaliações e sinais de seed (`collectedVia: "seed"`), incluindo a 1★ de exemplo do botão de simulação | `convex/seed.ts`, `convex/alerts.ts:143` | Legítimo (rotulado "exemplo", só na demo) | Places/Apify | Ok |
| 17 | Concorrentes de exemplo sem Firecrawl+Gemini | `convex/theo.ts:50` | Legítimo (fallback rotulado; com chave usa a web) | Firecrawl | Ok |
| 18 | Criadores de exemplo (`EXAMPLE_CREATORS`) sem Firecrawl+Gemini | `convex/parcerias.ts:125` | Legítimo (rotulado "exemplo") | Firecrawl | Ok |
| 19 | Medição de visibilidade em IA de exemplo | `convex/lib/demoExamples.ts` (`exampleVisibilityRun`), `convex/vera.ts:227` | Legítimo (rotulado "não é uma medição real") | Vera com Gemini | Ok |
| 20 | E-mails (relatório e alertas) "simulado" sem `RESEND_API_KEY` ou sem destinatário da equipe | `convex/lib/email.ts`, `convex/reports.ts`, `convex/alerts.ts:297` | Legítimo (registrado como simulado) | Resend | Ok (conferir a chave em prod) |
| 21 | Link rastreado da demo cai na página `/r/<code>/exemplo` (WhatsApp de mentira) | `convex/links.ts:241`, `convex/lib/clicks.ts:75` | Legítimo (número da demo é placeholder; os cliques contados são reais) | WhatsApp real do negócio | Ok |
| 22 | Biblioteca com mídia de banco de imagens | `convex/seed.ts` (`seedStockMedia`) | Legítimo (rotulado "Banco de imagens (exemplo)") | uploads do dono | Ok |
| 23 | `cliques no WhatsApp` em `metrics` dos posts reais fica 0 (a API não mede) | `convex/instagram.ts` (`saveSnapshot`) | Legítimo (o real é o link rastreado, mostrado à parte) | `/r/<code>` | Ok |

## Depois do deploy

1. Regerar um token de longa duração com `instagram_manage_insights` e `pages_read_engagement` (mais o que já tem) e gravar sem
   imprimir: `npx convex env set IG_ACCESS_TOKEN --prod` sem o valor (ele pede interativamente ou lê do stdin).
2. Rodar a coleta: `npx convex run instagram:syncAll --prod`. Ele agenda `instagram:sync` para a demo e para cada negócio conectado,
   e preenche o snapshot, `posts.metrics` (com insights) ou `posts.igBasic` (sem insights).
3. Conferir no Estúdio: bloco "REAL · @boracomer.demo" no "O que aprendemos" e, no painel do Instagram, o aviso de permissão sumindo.
