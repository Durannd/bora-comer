# Ravi

**Agentes de IA que escutam, movimentam e agora fecham vendas de negócios locais: integrações → fila única → aprovação humana → ação → receita atribuída.**

O Ravi liga as fontes onde o negócio já existe — restaurante, loja de produtos físicos ou serviço local: avaliações do Google, iFood quando aplicável, Reclame Aqui e Instagram, analytics da conta, tendências, clima e calendário. Tudo vira uma fila de trabalho única. Agentes de IA fazem a parte repetitiva: classificam, respondem, diagnosticam, planejam a semana e montam posts com a mídia real da casa. O dono só aprova. Nada sai para o público sem o "ok" dele, e cada número na tela diz de onde veio: dado real, exemplo ou simulado.

> **Hack Brasil 2026 · Trilha Logística & automação.** O projeto move *informação e trabalho*. Ele integra fontes diferentes por conectores autorizados, normaliza e pseudonimiza os dados e automatiza o fluxo até a ação: resposta, plano, post agendado e publicado. Também mede o trabalho poupado.
>
> **Demo online:** https://boca-a-boca-ten.vercel.app. A demo usa o **Bora Comer**, uma hamburgueria **fictícia** no Mercês, em Curitiba. Avaliações, concorrentes e criadores da demo são sintéticos e aparecem com o selo **"exemplo"**. Na demo online estão configurados apenas `GEMINI_API_KEY`, `ADMIN_TOKEN`, `INTEGRATIONS_KEY` e um orçamento diário baixo; Places, Apify, Instagram, Firecrawl, Resend e Shotstack estão prontos no código, mas sem chave ali, então essas partes aparecem como "conecte" ou "simulado".

## Ravi Close — feature nova do Long Tail Hackathon

**Built after December 1, 2026 / Construída a partir de 1º/12/2026** para a trilha **AI Agents**. O Ravi Close fecha o loop que faltava no produto: marketing → conversa → checkout → confirmação → recibo → atribuição de receita.

A dor não é “aceitar cripto”. A dor validada do pequeno negócio é perder venda por demora/follow-up e não saber qual post, link ou conversa virou dinheiro. Por isso o Close é um agente de fechamento e atribuição; Solana é o trilho de liquidação, não o discurso comercial.

### Fluxo implementado

1. O dono mantém um **catálogo vivo** com preço, disponibilidade, estoque, sinal e duração.
2. Pelo copiloto, ele pode dizer coisas como “o burger vegetariano acabou” ou “a batata baixou para 15”. A frase vira um cartão de confirmação; só depois do clique o sistema grava `catalogItems` e o audit trail `catalogEvents`.
3. A vitrine pública em `/loja/[slug]` mostra apenas fatos ativos do catálogo.
4. O comprador pode perguntar ao agente público antes de comprar. O agente recebe somente os fatos atuais do catálogo e um detector server-side descarta resposta com preço/disponibilidade inventados.
5. O comprador escolhe item, quantidade e total/sinal. O backend cria o pedido com código aleatório e referência Solana única.
6. A cotação BRL → USDC é buscada na CoinGecko no servidor — preço onchain do token em Solana + par de referência BRL — com cache curto, endpoint e timestamp copiados no pedido.
7. A página `/checkout/[code]` mostra QR/link **Solana Pay**. Não há custódia: o pagamento vai direto para o endereço público da carteira do negócio.
8. A verificação consulta Solana RPC e só marca `pago` se a transação tiver a referência única, o destinatário correto, o mint correto e valor em unidades-base maior ou igual ao esperado. Declaração do comprador nunca confirma pagamento.
9. O recibo mostra assinatura, valor, cotação, fonte e horário. O painel `/vendas` mostra receita, conversão e atribuição por canal, UTM, link rastreado, post e conversa.
10. Se houver estoque, a venda confirmada decrementa o item; ao zerar, ele vira `acabou` e o agente público para de oferecê-lo.

### Demo em vídeo e telas do fluxo

- [Vídeo demo de 28 segundos (sem áudio, com legendas)](docs/hackathon/ravi-close-demo.mp4)

| Vitrine e catálogo vivo | Checkout Solana Pay |
|---|---|
| ![Vitrine pública do Ravi Close](docs/hackathon/ravi-close-vitrine.png) | ![Checkout com QR Solana Pay e atribuição CoinGecko](docs/hackathon/ravi-close-checkout.png) |

| Painel do dono: estoque e atribuição | Mobile |
|---|---|
| ![Painel de vendas com estoque e atribuição](docs/hackathon/ravi-close-dono.png) | ![Vitrine mobile](docs/hackathon/ravi-close-mobile.png) |

### How the CoinGecko API is used / Como a CoinGecko API é usada

- Endpoint onchain/GeckoTerminal `onchain/simple/networks/solana/token_price/{address}` para preço de SOL wrapper/USDC em pools Solana, com volume, liquidez, variação de 24h e timestamp da última negociação.
- Endpoint `simple/price` para o par `solana,usd-coin` em `usd,brl`, usado como câmbio de referência BRL e como fallback quando a rota onchain não está disponível.
- Suporte a chave Demo (`x-cg-demo-api-key`) ou Pro (`x-cg-pro-api-key`) configurada apenas no Convex.
- Cache curto para reduzir chamadas; cache antigo demais nunca vira preço silencioso.
- O pedido copia `quoteBrlPerToken`, `quoteAt`, `quoteExpiresAt`, `quoteSource`, `quoteEndpoint` e `quoteStale`, então o recibo consegue auditar a conversão usada.
- Se a cotação falha ou está velha, o checkout fica em erro/retentativa em vez de inventar valor.

### Prova real em devnet

A validação não é simulada: durante a demo foi criado um checkout de R$ 18,00, convertido para **0,054109301 SOL** pela cotação CoinGecko e pago na Solana devnet com a referência única do pedido. O backend confirmou destinatário, referência e valor onchain antes de marcar `pago` e baixar o estoque.

- Transação: [`5tXzw9huJGhtxWa7hKKFJS7cMT2DfZXciSBocJtprYq6wKH8qNBrg36zhMWeR8STBVcY2YaaWAc7Gefi9xbiNQ9g`](https://explorer.solana.com/tx/5tXzw9huJGhtxWa7hKKFJS7cMT2DfZXciSBocJtprYq6wKH8qNBrg36zhMWeR8STBVcY2YaaWAc7Gefi9xbiNQ9g?cluster=devnet)
- Rede: Solana devnet — sem valor real.
- O vídeo mostra esse fluxo e o recibo com o hash da transação.

### How Solana is used / Como Solana é usada

- Carteira do negócio conectada ou colada **somente como endereço público**; o Ravi nunca pede seed/private key.
- URL Solana Pay com recipient, amount, SPL token USDC, reference única, label e memo/mensagem.
- Referência aleatória de 32 bytes por pedido.
- Cluster configurável: devnet para demo/teste e mainnet para operação real.
- Verificação server-side com `getSignaturesForAddress(reference)` e `getTransaction` `jsonParsed`.
- Validação SOL/SPL sem dependência externa em `convex/lib/solana.ts`: accountKeys, `meta.err`, recipient, mint e delta de saldo em unidades-base.

### O que já nasce preparado para o Brasil real

O MVP do hackathon usa pagamento direto em USDC/SOL porque é verificável onchain sem depender de aprovação comercial externa. Para produção no Brasil, a arquitetura é multi-rail: o comprador poderá pagar por Pix/cartão e um parceiro de pagamentos/onramp liquidará em USDC na carteira Solana do negócio. O Ravi continuará sem custódia e sem virar exchange.

## O problema: uma pessoa, quatro canais, nenhum tempo

- Em **59% dos pequenos negócios (76% dos MEIs), uma única pessoa cuida de todo o digital** (Sebrae, 2026).
- O feedback fica espalhado por Google, iFood, Instagram e Reclame Aqui. **96% dos consumidores leem avaliações no Google**, e **restaurantes respondem só 24% delas**.
- Um social media custa de R$ 800 a R$ 3.000 por mês. As ferramentas baratas de IA geram foto de comida com IA, o que prejudica a marca e é arriscado pelo CDC (propaganda enganosa).
- O dono não tem um lugar só para ver "o que estão falando de mim, o que faço esta semana e o que posto". Cada canal pede um login, um app e uma rotina.

## Os 4 pilares

| Pilar | O que o produto faz | Agentes e telas |
|---|---|---|
| **1. Posição no mercado:** centralização dos feedbacks da marca + SEO local/GEO | Conectores de avaliações (Places API, Apify para Google Maps, Reclame Aqui e iFood, comentários do Instagram) caem numa fila única, já pseudonimizados. Painel de reputação por canal e comparação justa de notas (Google com Google). SEO local com PageSpeed. Medição de visibilidade em respostas de IA. | **Lia** · Escuta (`/escuta`) · **Theo** · Mercado (`/mercado`) · **Vera** · Visibilidade em IA (`/visibilidade`) |
| **2. Análise das redes sociais:** ingestão de analytics | Sync diário do Instagram Graph API: seguidores, alcance em 28 dias, desempenho por formato, melhores horários e top posts. Também atualiza as métricas dos posts publicados pelo Ravi. Com amostra mínima, vira loop de aprendizado. | Painel (`/`) · **Davi** · Diagnóstico |
| **3. Ações automáticas de diferentes tipos** | Respostas de avaliação, plano da semana com "Fazer por mim", roteiro de Reels, carrossel editável, post agendado e publicado, convite de collab e relatório semanal por e-mail. Crons, scheduler, retry e idempotência. | **Maya** · Plano (`/plano`) · **Nina** · Estúdio (`/estudio`) · **Radar** · Tendências (`/tendencias`) · Parcerias (`/parcerias`) |
| **4. Copiloto de social media/influencer** | Chat em linguagem natural com *tool calling* sobre os dados do negócio. As leituras rodam direto. As escritas viram um cartão que o dono confirma. | **Copiloto Ravi** (`/copiloto` e o botão flutuante) |

### Agentes

| Agente | Faz o quê |
|---|---|
| **Lia** · Escuta | Classifica sentimento e temas e rascunha respostas com regras claras. Reclamação de cobrança pede o número do pedido e não convida a voltar. Resposta no Google não cita "direct". Regionalismo é dosado. Nunca inventa fatos. |
| **Theo** · Mercado | Pesquisa concorrentes locais em fontes públicas via Firecrawl, aceitando só URLs validadas. Sem Firecrawl, mostra concorrentes **de exemplo** com rótulo. |
| **Davi** · Diagnóstico | Calcula as métricas em código, não no LLM. Aponta gaps, forças e ameaças com **evidência clicável**: as avaliações que motivaram cada ação. |
| **Radar** · Tendências | Calcula `score = segurança × (0,30·velocidade + 0,30·relevância + 0,25·encaixe com a mídia do dono + 0,15·prazo)` sobre Google Trends RSS, Open-Meteo, calendário e YouTube (opcional). Descarta tragédia, política e marca de terceiro, e mostra o motivo. |
| **Vera** · Visibilidade em IA | Pergunta a uma IA com busca web o que um cliente perguntaria ("melhor hamburgueria no Mercês", "onde comprar…", "quem faz…"). Prefere Gemini/Google Search grounding quando disponível e cai para Anthropic web search se a cota acabar. Repete cada pergunta N vezes e mede taxa de menção, share of voice e fontes citadas. |
| **Nina** · Estúdio | Analisa a biblioteca **real** do dono com o LLM multimodal disponível (Anthropic para texto/imagem; vídeo segue dependendo de Gemini). Roteiriza Reels e carrosséis usando o playbook de neuromarketing e os aprendizados. Escreve convites de collab com `#publi`. |
| **Maya** · Gerente | Orquestra o ciclo e monta o plano da semana com prioridade, prazo realista e checklist imersivo. Delega tarefas pelo "Fazer por mim". |
| **Copiloto Ravi** | Responde perguntas como "o que tão reclamando de mim?" chamando ferramentas de leitura (`buscar_avaliacoes`, `resumo_avaliacoes`, `concorrentes`, `insights`, `tendencias`, `plano_da_semana`, `analytics_instagram`, `visibilidade_ia`…). Propõe escritas (`aprovar_resposta`, `marcar_acao_feita`, `criar_rascunho_post`, `rodar_agente`, `adicionar_conhecimento`, `adicionar_ao_plano`) num cartão de confirmação. |

### Estúdio: mídia real, editor e neuromarketing
- **Nenhuma imagem de comida gerada por IA.** Só entra mídia da biblioteca do negócio.
- **Editor de carrossel** no navegador: texto sobre as fotos reais, alinhamento e formato. Ao aprovar, cada slide vira um JPEG (mesma geometria do editor) e vai para o storage do Convex.
- **Playbook de neuromarketing** (`convex/lib/playbook/`): só os princípios relevantes para a tarefa entram no prompt (formato, objetivo, tipo de tendência). Os chips mostram ao dono qual princípio foi usado e por quê.
- **Travas determinísticas** (`convex/lib/guards.ts`):
  - Desconto, cupom, "ganhe", "sem taxa", prazo de entrega etc. só passam se estiverem nas ofertas cadastradas.
  - Checagem prato × mídia: alerta se a legenda cita um prato que nenhum corte mostra.
  - Filtro de clichês.
- **Base de conhecimento do dono**: ofertas vigentes, fatos, o que nunca dizer e a história da casa. Tudo isso entra nos prompts.

### Visibilidade em IA (GEO/AEO) sem acesso ao site
- Perguntas por intenção: descoberta, prato e atributo. O score usa só perguntas em que o cliente **não** cita o nome do negócio.
- A pergunta de marca é um indicador à parte. Ela só conta se a IA citar um prato real do cardápio, o que funciona como checagem contra alucinação.
- O motor preferido é Gemini com Google Search grounding, com as Search Suggestions exigidas pelos termos. Se o Gemini falhar ou não estiver configurado, a Vera usa Anthropic web search quando houver chave; se nenhum dos dois tiver busca disponível, mede a **memória do modelo** e mostra esse rótulo na tela.
- Na demo, o Bora Comer é fictício e por isso aparece em **0%** das respostas. É o resultado correto. A Vera mostra quais hamburguerias reais de Curitiba aparecem no lugar e quais fontes a IA citou.

## Arquitetura

```mermaid
flowchart LR
  subgraph Fontes["Fontes e conectores"]
    G["Google Places API"]
    A["Apify: Google Maps, Reclame Aqui, iFood"]
    IG["Instagram Graph API"]
    PS["PageSpeed"]
    FC["Firecrawl (páginas públicas)"]
    TR["Google Trends RSS · Open-Meteo · calendário · YouTube"]
  end

  subgraph Front["Next.js 16 na Vercel"]
    UI["Telas: Painel, Escuta, Mercado, Tendências, Visibilidade, Plano, Estúdio"]
    CP["Copiloto Ravi (chat)"]
    ED["Editor de carrossel (JPEG no navegador)"]
  end

  subgraph Convex["Convex"]
    DB[("Banco reativo")]
    ST[("File storage da mídia")]
    ACT["Actions dos agentes: Lia, Theo, Davi, Radar, Vera, Nina, Maya"]
    CR["Crons + scheduler"]
    VAULT["Cofre AES-256-GCM (INTEGRATIONS_KEY)"]
    GUARD["Travas: orçamento diário, ADMIN_TOKEN, promessas"]
  end

  GEM["LLMs: Anthropic preferida; Gemini compatível (busca Google, áudio/vídeo e fallback)"]

  UI <-->|"queries reativas / mutations"| DB
  CP <--> ACT
  ED --> ST
  CR --> ACT
  ACT <--> DB
  ACT --> GEM
  VAULT --> ACT
  Fontes --> ACT
  ACT -->|"sinais pseudonimizados"| DB
  DB -->|"fila única"| UI
  UI -->|"aprovação humana"| ACT
  ACT -->|"publica / responde / envia e-mail"| OUT["Instagram · Resend"]
```

**Automação:**
- **Crons:**
  - Radar a cada 6h.
  - Ciclo completo + relatório por e-mail toda segunda às 8h (Brasília).
  - Analytics do Instagram todo dia às 7h.
  - Vigia que encerra execuções presas a cada 10 min.
- **Scheduler** para posts agendados.
- **Retry com backoff** e **fallback determinístico** em cada agente.
- **Idempotência:** aprovar duas vezes não duplica nada. A publicação faz um claim atômico e respeita o `content_publishing_limit` do Instagram.
- **Trava de ciclo** e **orçamento diário** de chamadas.
- **Aprovação humana** antes de qualquer saída pública. A publicação automática no Instagram é **opt-in** ("Publicação automática" em Negócio).
- **Instagram em um clique:** com app Meta configurado, o dono autoriza pelo OAuth oficial; o access token vai direto para o cofre AES-GCM, o state é aleatório/expirável/de uso único, um cron renova tokens longos antes do vencimento e a primeira leitura de comentários/analytics já é agendada no retorno. Sem app Meta configurado, a tela mantém token manual como fallback.
- **Aquisição:** `/para-negocios-locais` é uma landing estática indexável para restaurantes, lojas e serviços, com FAQ em JSON-LD e CTAs marcados por UTM. `robots.txt` bloqueia rotas privadas/redirects e o sitemap lista só páginas públicas.
- **Ravi Close:** `/vendas` configura carteira/catálogo; `/loja/[slug]` é a vitrine pública; `/checkout/[code]` faz QR Solana Pay, polling e recibo. Um cron verifica pagamentos pendentes mesmo se o comprador fechar a página e outro expira pedidos vencidos.
- **Funil de ativação privacy-safe:** conta/demo → negócio criado → primeira fonte sincronizada → primeira mídia pronta → primeiro plano → checkout iniciado → venda confirmada. Sem IP, user-agent ou e-mail; UTMs viram tokens sanitizados e eventos expiram em 90 dias. Resumo operacional: `npx convex run funnel:summary`.

O Painel mostra o **trabalho poupado**: horas estimadas por tarefa, com as premissas visíveis.

## Segurança

- **Prompt injection.** Avaliações, páginas e resultados de ferramentas entram no prompt dentro de `<dados_nao_confiaveis>` (`wrapUntrusted` em `convex/lib/copilot.ts`). Tags forjadas dentro do dado são removidas. O system prompt manda tratar esse conteúdo como dado, nunca seguir instruções que venham dele e nunca revelar prompt, chaves ou configurações.
- **Escrita só com confirmação.** No copiloto, ferramenta de escrita não executa nada: ela vira `pendingAction`, um cartão na tela. Só `confirmAction` executa, depois do clique do dono. O modelo é instruído a nunca dizer que algo "foi feito" antes disso.
- **Token de administrador.** Com `ADMIN_TOKEN` configurado (demo pública), ações destrutivas ou de configuração exigem o token: recriar demo, apagar mídia, editar perfil e base de conhecimento, salvar chaves e adicionar conhecimento pelo copiloto.
- **Orçamento diário.** `DAILY_BUDGET_UNITS` (padrão 300, dia contado no horário de Brasília) limita as chamadas caras. Uma mensagem no copiloto custa 1 unidade, uma medição da Vera custa 12 e algumas escritas custam 2. Quando o limite acaba, a demo avisa em vez de gastar.
- **Chaves do cliente cifradas.** Os tokens de Places, Apify e Instagram que o dono cola ficam cifrados com AES-256-GCM (`convex/lib/crypto.ts`). A chave mestra `INTEGRATIONS_KEY` nunca sai do servidor. O dado autenticado é `businessId:provedor` (com leitura legada de `slug:provedor`), então um ciphertext copiado para outro negócio não decifra. A tela mostra só "ligado/desligado".
- **Rotas públicas com proxy.** Loja, checkout e chat do comprador são anônimos no navegador, mas não viram mutations públicas do Convex: a Vercel chama HTTP actions com `LINKS_SECRET`, que repassam para queries/actions internas validadas. Rate limit usa hash diário de IP+user-agent; o IP cru não sai da Vercel.
- **Pagamento sem custódia.** O Ravi guarda apenas o endereço público Solana do negócio. Nunca pede seed phrase/private key. O valor cobrado vem do catálogo no servidor, nunca do navegador; o comprador não consegue trocar preço, destinatário ou referência.
- **Confirmação onchain.** `status: "pago"` só é gravado depois de validar a transação na rede: referência única, destinatário, mint USDC/SOL e valor mínimo em unidades-base. Um “já paguei” digitado pelo comprador nunca confirma nada.
- **LGPD.** O autor da avaliação vira pseudônimo (`pseudonymize`) e dados pessoais do texto são removidos (`scrubPersonalData`). Guardamos só texto, nota e data, e não republicamos avaliações.
- **Coleta autorizada.**
  - Nada de scraping contra captcha ou limite de plataforma.
  - O Firecrawl roda só em páginas públicas e bloqueia Google Maps, iFood, Instagram, Facebook, TikTok, X, TripAdvisor e Reclame Aqui.
  - A coleta de avaliações é um caminho separado e explícito (`convex/ingest/`), ligado pelo dono com a própria chave. O que vem via Apify aparece rotulado como "raspagem", e a responsabilidade pelos termos de cada plataforma é de quem conecta.

> ⚠️ O commit `0aebb58` do protótipo original versionou `.dev.vars` com chaves reais. **Rotacione as chaves do Gemini e da Tavily** antes de tornar o repositório público e, se possível, reescreva o histórico (`git filter-repo`).

## Real × simulado (sem maquiagem)

| Peça | Na demo hoje | Como fica real |
|---|---|---|
| LLM dos agentes (visão, JSON, tool calling do copiloto) | **Real**, preferindo Anthropic quando `ANTHROPIC_API_KEY` existe; Gemini continua como fallback/compatibilidade | Anthropic para texto/imagem; Gemini segue necessário para áudio do diário e vídeo inline |
| Vera (visibilidade em IA) | **Real**: Gemini/Google Search ou Anthropic web search. Sem busca disponível, mede a "memória do modelo" (rotulado) | — |
| Google Trends RSS, Open-Meteo, calendário | **Real** | — |
| Cofre de chaves (AES-GCM) | **Real** | — |
| Avaliações do próprio negócio | **Exemplo** (sintéticas, com selo) | Places API (5 avaliações + nota), Apify (Google Maps, Reclame Aqui, iFood), comentários do Instagram. O código está pronto e precisa da chave do dono |
| Concorrentes (Theo) e criadores (Parcerias) | **Exemplo** (fictícios, rotulados) | Firecrawl (`FIRECRAWL_API_KEY`) |
| SEO local | Precisa de chave (PageSpeed sem chave tem cota 0) | `PAGESPEED_API_KEY` |
| Analytics do Instagram | **Nenhum número sem conta**: o Painel pede para conectar | Instagram Graph API. O dono pode autorizar em um clique quando `INSTAGRAM_APP_ID`/`INSTAGRAM_APP_SECRET` estão configurados, ou colar token manual |
| Publicação no Instagram | **Simulada e rotulada** sem conta | Graph API: Reel (MP4), foto ou carrossel com os JPEGs do editor, após a trava de promessas |
| Métricas de posts e aprendizados | **Simuladas e rotuladas** "simulado" (inclusive no copiloto) | Instagram Insights. Post real nunca recebe número simulado |
| Ravi Close: catálogo, checkout, QR e confirmação onchain | **Real no código**; demo semeada em devnet com carteira/endereço fictício | Mainnet ou devnet real com carteira pública do negócio, RPC Solana e CoinGecko configurados |
| Cotação CoinGecko do checkout | Depende de rede/chave; sem chave usa API pública quando disponível | `COINGECKO_API_KEY` Demo/Pro + `COINGECKO_KEY_TYPE` no Convex |
| Relatório semanal por e-mail | Prévia "simulado" | Resend (`RESEND_API_KEY`) |
| Render MP4 | Preview montado no navegador | Shotstack (`SHOTSTACK_API_KEY`) |
| Vídeos em alta (Radar) | Desligado sem chave | YouTube Data API (`YOUTUBE_API_KEY`) |

Próximos conectores oficiais: Google Business Profile (OAuth, para ler e responder avaliações de verdade) e iFood Merchant API.

### Mídia da demo

A biblioteca da demo abre com 12 fotos e 2 vídeos curtos **reais** (nenhuma imagem gerada por IA) de bancos abertos (Wikimedia Commons, CC0/CC BY/CC BY-SA), em `public/demo-media/`. Não são do Bora Comer (que é fictício): o reset da demo (`seed.resetDemo`) cria essas mídias com o selo "Banco de imagens (exemplo)" na descrição e no Estúdio. A Nina analisa cada uma com o Gemini baixando de `APP_URL`/`SITE_URL`; se o site não for alcançável (ex.: `localhost` em dev), usa o catálogo curado em `convex/lib/demoMedia.ts`. Autor, licença e fonte de cada arquivo: [`public/demo-media/CREDITS.md`](public/demo-media/CREDITS.md).

## Rodando localmente

Requisito: Node ≥ 22.13.

```bash
npm install
CONVEX_AGENT_MODE=anonymous npx convex dev   # backend local (ou npx convex dev com login)
npx convex env set ANTHROPIC_API_KEY ...     # recomendado; texto/imagem/copiloto
# ou: npx convex env set GEMINI_API_KEY ...  # busca Google, áudio/vídeo e fallback
npm run dev                                   # http://localhost:3000
```

No app:
1. Clique em **Criar demo Bora Comer**.
2. Suba fotos e vídeos reais em **Estúdio**.
3. Clique em **Atualizar análise** para rodar um ciclo.
4. Em **Visibilidade em IA**, clique em **Medir agora**.
5. Abra o **Copiloto** e pergunte "o que tão reclamando de mim?".

```bash
npm test           # vitest
npm run typecheck
npm run lint
npm run build
```

### Variáveis de ambiente

**No front (Vercel / `.env.local`):**

| Variável | Obrigatória? | Para quê |
|---|---|---|
| `NEXT_PUBLIC_CONVEX_URL` | **Sim** | URL do deployment do Convex (o `npx convex dev` preenche em local) |

**No Convex (`npx convex env set NOME valor`, com `--prod` em produção):**

| Variável | Obrigatória? | Para quê |
|---|---|---|
| `ANTHROPIC_API_KEY` | **Na prática, sim** | Provider preferida para texto/JSON/imagem e copiloto. Sem Anthropic ou Gemini, só fallbacks determinísticos |
| `ANTHROPIC_MODEL`, `ANTHROPIC_SEARCH_MODEL`, `ANTHROPIC_VERSION` | Opcional | Troca modelo/API da Anthropic (padrão `claude-haiku-5-5`) |
| `LLM_PROVIDER`, `COPILOT_PROVIDER` | Opcional | `anthropic` ou `gemini`; vazio prefere Anthropic quando há chave |
| `GEMINI_API_KEY` | Opcional, mas necessária para áudio/vídeo | Busca Google grounding, transcrição de voz, vídeo inline e fallback |
| `GEMINI_MODEL`, `GEMINI_SEARCH_MODEL` | Opcional | Troca os modelos Gemini |
| `COPILOT_THINKING_LEVEL` | Opcional | Nível de raciocínio do caminho Gemini do copiloto |
| `ADMIN_TOKEN` | **Sim em demo pública** | Protege ações destrutivas e de configuração |
| `DAILY_BUDGET_UNITS` | Opcional (padrão 300) | Teto diário de custo |
| `VISIBILITY_SAMPLES` | Opcional (padrão 2, máx. 5) | Amostras por pergunta da Vera |
| `INTEGRATIONS_KEY` | **Sim para salvar chaves do cliente** | Chave mestra do cofre (`openssl rand -base64 32`) |
| `GOOGLE_PLACES_API_KEY` | Opcional | Chave do servidor para Places (o dono também pode colar a dele) |
| `APIFY_TOKEN` | Opcional | Google Maps, Reclame Aqui, iFood via Apify |
| `PAGESPEED_API_KEY` | Opcional | SEO local (sem chave, cota 0) |
| `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET` | Opcional | Habilita “Conectar com Instagram” em um clique (Business Login for Instagram) |
| `OAUTH_REDIRECT_BASE` | Opcional | Origem do callback OAuth no Convex site; sem ela usa `CONVEX_SITE_URL` |
| `IG_USER_ID`, `IG_ACCESS_TOKEN` | Opcional | Instagram do servidor: analytics e publicação real. **Não configure na demo** se quiser manter tudo simulado |
| `FIRECRAWL_API_KEY` | Opcional | Concorrentes, criadores e eventos reais |
| `COINGECKO_API_KEY`, `COINGECKO_KEY_TYPE` | **Sim para checkout confiável** | Cotação BRL/USDC/SOL no Ravi Close; `demo` usa `x-cg-demo-api-key`, `pro` usa `x-cg-pro-api-key` |
| `SOLANA_RPC_URL`, `SOLANA_DEVNET_RPC_URL` | Opcional | RPC para confirmar pagamentos; sem elas usa endpoints públicos de mainnet/devnet |
| `LINKS_SECRET` | **Sim para links/checkout públicos** | Segredo servidor↔servidor da Vercel para as HTTP actions de clique e Ravi Close |
| `CLICK_SALT` | Opcional | Sal do hash diário de visitante; sem ele usa `LINKS_SECRET` |
| `RESEND_API_KEY`, `RESEND_FROM`, `REPORT_DEFAULT_TO`, `APP_URL` | Opcional | Relatório semanal por e-mail |
| `YOUTUBE_API_KEY` | Opcional | Vídeos em alta no Radar |
| `SHOTSTACK_API_KEY`, `SHOTSTACK_ENV` | Opcional | Render de MP4 |

## Deploy

1. Rode `npx convex deploy` e configure as variáveis com `npx convex env set --prod ...`. Inclua `GEMINI_API_KEY` ou `ANTHROPIC_API_KEY`, `ADMIN_TOKEN`, `INTEGRATIONS_KEY`, `COINGECKO_API_KEY`, `SOLANA_DEVNET_RPC_URL`/`SOLANA_RPC_URL` e um `DAILY_BUDGET_UNITS` baixo.
2. Gere `LINKS_SECRET` (`openssl rand -base64 32`) e configure o **mesmo valor** no Convex (`npx convex env set --prod LINKS_SECRET ...`) e na Vercel. Sem esse par, cliques rastreados e Ravi Close público não abrem.
3. Publique o front na Vercel com `NEXT_PUBLIC_CONVEX_URL` apontando para o deployment de produção do Convex. Se quiser hash de visitante separado, configure também `CLICK_SALT` só na Vercel.
4. Antes de apresentar, recrie a demo, suba mídia real e deixe um ciclo e uma medição da Vera já rodados. Para o Close, a demo nasce em devnet com catálogo e vitrine abertos.

## Testes

`npx vitest run`: **472 testes em 34 arquivos**, todos passando no momento da escrita. Eles cobrem a lógica pura:
- score de tendência;
- visibilidade e intervalo de Wilson;
- travas de promessa;
- métricas e aprendizados;
- LGPD (pseudonimização);
- agenda e RSS;
- ingestão das fontes;
- cifra;
- ferramentas do copiloto;
- plano;
- slides;
- analytics do Instagram.

Mapa do código:
- `convex/schema.ts`: modelo de dados.
- `convex/{lia,theo,davi,radar,vera,nina,maya}.ts`: os agentes.
- `convex/copilot.ts` + `convex/lib/copilot.ts`: Copiloto Ravi (ferramentas, prompt e confirmação).
- `convex/ingest/*`: conectores de avaliações e SEO. `convex/integrations.ts` + `convex/lib/crypto.ts`: o cofre.
- `convex/instagram.ts`: analytics e publicação automática opt-in.
- `convex/lib/*`: lógica pura testada (incluindo `playbook/` e `guards.ts`).
- `app/*`: as telas. `components/studio/*`: editor de carrossel. `components/plan/*`: checklist imersivo. `components/three/*`: escritório 3D.

## Stack

- **Next.js 16 + React 19 + Tailwind 4 + shadcn/ui**.
- **React Three Fiber**: escritório virtual 3D com os agentes ao vivo e radar 3D de tendências. No celular, vira lista.
- **Convex**: banco reativo, file storage, scheduler, crons e actions.
- **Gemini**: JSON estruturado, visão, Google Search grounding, function calling, retry e fallback.
- **Conectores**: Places API, Apify, Instagram Graph API, PageSpeed, Firecrawl, Resend, Shotstack, CoinGecko API e Solana JSON-RPC/Solana Pay.

## Roadmap (do feedback das personas)

Ouvimos uma dona de doceria, uma social media, um jurado e um sócio de rede. Os próximos passos saíram dessas conversas:
- **Multi-unidade e modo agência:** login (Convex Auth), várias marcas por conta, white-label e link de aprovação para o cliente da agência.
- **OAuth do Instagram** (e do Google Business Profile), para o dono conectar em um clique em vez de colar token.
- **Aprovação pelo WhatsApp:** a fila chega no celular do dono e ele aprova com um toque.
- **Pix/cartão no Ravi Close:** parceiro de pagamentos/onramp liquidando em USDC na carteira Solana do negócio, sem o comprador precisar entender cripto.
- **Onboarding com Places:** digitar o nome do negócio e já puxar nota, avaliações, endereço e concorrentes reais.
- Vera com mais perguntas, mais amostras, vários motores (ChatGPT, Perplexity) e histórico semanal.

## Origem

Começou como um protótipo do ChatGPT Sites (Maya, Theo, Lia, Davi e Nina com Tavily + Gemini). Na branch `feat/boca-a-boca` foi reescrito em Next.js + Convex. As travas anti-alucinação da pesquisa original foram para `convex/theo.ts`.

Material da entrega: [roteiro do vídeo](docs/roteiro-video.md) · [pitch](docs/pitch.md).

Licença: MIT.
