# Ravi

O Ravi cuida das redes sociais, da reputação e do fechamento de vendas de um pequeno comércio: lê avaliações, prepara posts com fotos reais, publica depois do OK do dono, atende o comprador, cobra pela página e mostra qual ação de marketing virou receita. Também cria o influencer da marca, um personagem 3D com voz, e opera pelo site, Telegram ou WhatsApp.

**Para quem:** restaurante, padaria, salão, pet shop, loja, oficina. Qualquer negócio local em que uma pessoa só faz tudo.

**No ar:** https://ravi-social.vercel.app · **Hack Brasil 2026**, trilha Logística e automação · [Licença MIT](LICENSE)

## Ravi Close — feature nova do Long Tail Hackathon

**Built after December 1, 2026 / Construída a partir de 1º/12/2026** para a trilha **AI Agents** do Long Tail Hackathon (CoinGecko API × Solana). O Ravi Close fecha o loop que faltava no produto: marketing → conversa → checkout → confirmação onchain → recibo → atribuição de receita.

A dor não é “aceitar cripto”. É perder venda por demora/follow-up e não saber qual post, link ou conversa virou dinheiro. O problema é mensurável: em um estudo clássico da [Harvard Business Review](https://hbr.org/2011/03/the-short-life-of-online-sales-leads) com leads online, 23% das empresas nunca responderam ao lead de teste, a média de resposta foi 42 horas e tentar contato em até 1 hora tornou a qualificação quase 7× mais provável do que esperar mais uma hora. Solana é o trilho de liquidação programável; o produto é fechamento e atribuição de vendas.

**English judge summary:** Ravi Close turns the existing Ravi marketing agent into an agentic commerce loop. Posts and campaigns bring buyers; a public sales agent answers from the live catalog on the web or through a Telegram deep link; “I want 2” becomes a buyer-confirmed checkout; CoinGecko market data prices and controls quote risk; Solana Pay settles directly to the merchant; onchain verification updates inventory and revenue attribution; and the owner copilot can answer what sold by channel, campaign, link or post to guide the next marketing action. Nothing is custodial and no order is created without buyer confirmation.

### Judge map

| What judges look for | Where Ravi Close answers it |
|---|---|
| **Usefulness** | Small businesses lose sales in slow follow-up and cannot tell which marketing action became revenue; the demo starts from that measurable pain. |
| **CoinGecko data at work** | Price, liquidity, 24h volume/movement, aggregate-reference divergence, endpoint and timestamp decide checkout display and quote expiry. |
| **Execution** | The judge quickstart runs without setup; checkout, receipt, inventory, attribution and owner copilot are live in production. |
| **Solana integration** | Solana Pay references, direct merchant settlement and RPC verification of recipient/reference/mint/exact amount are core to the order lifecycle. |
| **Grounded agent** | The buyer agent answers only from live catalog facts; the sold-out vegetarian burger test shows the guardrail. |
| **Design and demo** | The 3-minute video shows the full loop: posts, catalog, Telegram entry, buyer confirmation, market check, onchain proof and owner attribution. |

### Fluxo implementado

1. O dono mantém um **catálogo vivo** com preço, disponibilidade, estoque, sinal e duração.
2. Pelo copiloto, ele pode dizer “o burger vegetariano acabou” ou “a batata baixou para 15”. A frase vira cartão de confirmação; só depois do clique o sistema grava `catalogItems` e o audit trail `catalogEvents`.
3. A vitrine pública `/loja/[slug]` mostra apenas fatos ativos do catálogo; `/agente/[slug]` é a URL profunda pública em que o cliente cai direto na conversa com o assistente daquela loja. O deep link `https://t.me/boracomer_bot?start=agente_<slug>` abre o mesmo agente de vendas no bot oficial do Telegram.
4. O comprador pode perguntar ao agente público antes de comprar. O agente recebe somente fatos atuais do catálogo, e um detector server-side descarta resposta com preço/disponibilidade inventados.
5. Se o comprador diz “quero 2 batatas” — na web ou no Telegram — o agente monta um cartão de pedido. Nada é criado automaticamente: o checkout só nasce depois da confirmação explícita e passa pela mesma validação de estoque/rate-limit. No Telegram, o botão “Confirmar e pagar” devolve o link seguro do checkout.
6. O backend cria pedido com código aleatório e referência Solana única.
7. A cotação BRL → SOL/USDC é buscada na CoinGecko no servidor, com cache curto, endpoint, timestamp, liquidez/volume/variação de mercado quando disponíveis e flag de stale copiados no pedido. O market check também decide a validade: risco de volatilidade/liquidez ou profundidade incompleta encurta a cotação automaticamente; em atenção, QR/link só aparecem depois de confirmação explícita.
8. `/checkout/[code]` mostra QR/link **Solana Pay** e um market check auditável. Não há custódia: o pagamento vai direto para o endereço público da carteira do negócio.
9. A verificação consulta Solana RPC e só marca `pago` se a transação tiver referência única, destinatário correto, mint correto quando houver e valor em unidades-base maior ou igual ao esperado.
10. O recibo mostra assinatura, valor, cotação, fonte, horário e atribuição oficial CoinGecko/GeckoTerminal. `/vendas` mostra receita, conversão e atribuição por canal, UTM, link rastreado, post e conversa; o canal `conversa` só é gravado quando o backend encontra o cartão de checkout compatível na sessão. O copiloto do dono lê esses mesmos dados e responde “quanto vendeu pela conversa?” ou “qual link trouxe receita?” sem expor dados pessoais do comprador.
11. Se houver estoque, a venda confirmada decrementa o item; ao zerar, ele vira `acabou` e o agente público para de oferecê-lo.

### Judge quickstart — 60 seconds

1. Open the direct sales agent: https://ravi-social.vercel.app/agente/bora-comer — or the full storefront at https://ravi-social.vercel.app/loja/bora-comer
2. In the buyer assistant, tap **“Quero 2 batatas”** or type that phrase. The agent builds an order card from the live catalog; checkout is created only after the buyer confirms. Telegram alternative: open https://t.me/boracomer_bot?start=agente_bora-comer, write “quero 1 molho” and confirm in the bot.
3. In checkout, inspect the Solana Pay QR/link, BRL → SOL/USDC quote, timestamp, liquidity/24h volume/24h movement when available, auditable endpoint and CoinGecko/GeckoTerminal attribution. No payment is required to inspect this flow.
4. To inspect the final state without paying, open a real devnet receipt created from a conversation sale: https://ravi-social.vercel.app/checkout/EgVOAqyUR5W45dF4
5. Optional: pay with a Solana wallet on **devnet** using faucet SOL. Never send real assets; the demo is on devnet. Then enter “Ver a demo” in the app and open `/vendas` to inspect inventory, revenue and attribution.

### Demo, screenshots and onchain proof

- [178-second demo video, no audio, with English captions](docs/hackathon/ravi-close-demo.mp4)
- Prova principal da jornada conversacional: [`52X93iiwa48MM8zg4cUfM3CjDLaa7SqosHqEPKJFgDT2MvtTuCuttMtkcxzsETvYQd7cKfD6Zzhhkh42NbXq2Lo8`](https://explorer.solana.com/tx/52X93iiwa48MM8zg4cUfM3CjDLaa7SqosHqEPKJFgDT2MvtTuCuttMtkcxzsETvYQd7cKfD6Zzhhkh42NbXq2Lo8?cluster=devnet) — “quero 1 molho” virou checkout de R$ 5,00, com 0,015378935 SOL validado onchain, estoque decrementado de 36 para 35, cotação verificada e diferença de apenas 0,088% em relação à referência agregada.
- Transação anterior da vitrine direta: [`5H3EawBX3VC1dqpRLyRkGhZnyEWyukamWzMu7aK7Z2EKXZrkxKLwhbedEtBEN8Rqa5uhuL622sRqdkJLG68juYWt`](https://explorer.solana.com/tx/5H3EawBX3VC1dqpRLyRkGhZnyEWyukamWzMu7aK7Z2EKXZrkxKLwhbedEtBEN8Rqa5uhuL622sRqdkJLG68juYWt?cluster=devnet) — checkout de R$ 5,00 convertido para 0,015063382 SOL e confirmado pelo backend antes de marcar `pago`.

| Vitrine e catálogo vivo | Agente montando pedido | Recibo com market check |
|---|---|---|
| ![Vitrine pública do Ravi Close](docs/hackathon/ravi-close-vitrine.png) | ![Conversa com cartão de pedido sugerido](docs/hackathon/ravi-close-conversa.png) | ![Recibo pago com market check e atribuição CoinGecko](docs/hackathon/ravi-close-checkout.png) |

| Painel do dono |
|---|
| ![Painel de vendas com estoque e atribuição](docs/hackathon/ravi-close-dono.png) |

### How the CoinGecko API is used / Como a CoinGecko API é usada

- `onchain/simple/networks/solana/token_price/{address}` prices wrapped SOL/USDC in Solana pools and also requests liquidity/reserve, 24h volume and 24h movement.
- Checkout turns those facts into an operational market check: whether market depth is complete, whether liquidity/volume/volatility needs attention, when data was updated, and whether the onchain price diverges from the aggregate reference. That result changes behavior: quotes automatically expire sooner when confidence drops and, during attention states, payment controls are revealed only after explicit acknowledgment.
- `simple/price` for `solana,usd-coin` in `usd,brl` provides the BRL reference rate and final fallback; if the authenticated onchain route fails, GeckoTerminal/CoinGecko is tried first to preserve liquidity/volume/movement data, and the FX source is identified on the order.
- Demo/Pro keys stay only in Convex (`COINGECKO_API_KEY`, `COINGECKO_KEY_TYPE`), never in the browser or repository.
- Every order copies rate, endpoint, timestamp, expiry, source, `quoteStale` flag and market metrics; stale or unavailable market data never becomes invented pricing.
- Checkout and receipt show “Powered by CoinGecko API” with a link and, when applicable, “On-chain data provided by GeckoTerminal”.

### How Solana is used / Como Solana é usada

- The merchant connects a wallet by signing a message, or manually pastes only a **public address** as an advanced fallback; Ravi never asks for seed phrases or private keys.
- Every order receives a random 32-byte reference and a Solana Pay URL/QR with recipient, amount, reference, label and message; USDC includes the SPL mint and SOL uses native transfer.
- Configurable cluster: devnet for the demo/testnet proof and mainnet for real operation.
- Server-side verification uses `getSignaturesForAddress(reference)` and `getTransaction` `jsonParsed`, validating `meta.err`, account keys, recipient, mint when applicable and exact base-unit transfer delta.
- One cron revalidates pending payments and another expires stale orders, releasing reserved inventory.

Arquivos principais: `convex/lib/solana.ts`, `convex/lib/coingecko.ts`, `convex/close.ts`, `convex/salesAgent.ts`, `app/loja/[slug]`, `app/agente/[slug]`, `app/checkout/[code]` e `app/vendas`.

### Preparado para o Brasil real

O MVP do hackathon usa pagamento direto em SOL/USDC porque é verificável onchain sem depender de aprovação comercial externa. Para produção no Brasil, a arquitetura é multi-rail: o comprador poderá pagar por Pix/cartão e um parceiro de pagamentos/onramp liquidará em USDC na carteira Solana do negócio. O Ravi continuará sem custódia e sem virar exchange.


## Teste em 3 passos

1. Abra https://ravi-social.vercel.app e toque em **Ver a demo**. Não precisa de cadastro.
2. Em **Avaliações**, leia uma resposta pronta da Lia. Em **Posts**, abra um post e veja o motivo, o horário sugerido e o botão de baixar.
3. Em **Assistente**, pergunte "o que estão reclamando de mim?". Depois peça um post e veja o cartão de confirmação aparecer antes de qualquer ação.

A demo usa a **Bora Comer**, uma hamburgueria fictícia de Curitiba. A conta é compartilhada e a senha é pública de propósito: ela está na tela de entrada e em [lib/demo-login.ts](lib/demo-login.ts). Atenção: publicar na demo posta de verdade no perfil de teste @boracomer.demo.

## O que é real e o que é simulado

| Parte | Na demo | Observação |
|---|---|---|
| Agentes, Assistente, análise de fotos e voz | **Real** (Gemini) | Há um limite diário de uso, para controlar o custo |
| Publicação e números do Instagram | **Real**, na conta @boracomer.demo | Posts antigos da demo têm números simulados, com selo |
| Vídeo do Reel | **Real**, gerado no servidor ou no navegador | [docs/render-servidor.md](docs/render-servidor.md) |
| Assuntos em alta | **Real** (Google Trends, clima, calendário, busca do Google) | |
| Concorrentes e criadores | **Real** quando achados em páginas públicas (Firecrawl) | Os de exemplo têm selo e saem quando há 3 reais |
| Presença nas IAs | **Real** (Gemini com busca do Google) | O negócio é fictício, então é normal não ser citado |
| Avaliações do Google e do iFood | **Exemplo**, com selo | A Bora Comer não existe nesses canais. Os conectores estão em [convex/ingest](convex/ingest) |
| Fotos e vídeos da biblioteca | **Banco de imagens**, com selo | Autores e licenças em [CREDITS.md](public/demo-media/CREDITS.md) |
| Telegram | **Real** | [docs/telegram.md](docs/telegram.md) |
| WhatsApp | **Real**, com o número de teste da Meta | Esse número só fala com telefones cadastrados. Ver [docs/whatsapp.md](docs/whatsapp.md) |

**O que ainda não existe:** enviar a resposta direto para o Google ou o iFood (o dono aprova, copia e cola). A conexão do Instagram em um clique já está implementada; ativá-la para clientes reais depende da revisão do app na Meta. O inventário completo está em [docs/mocks-e-simulacoes.md](docs/mocks-e-simulacoes.md).

**Preço:** dois planos por mês, Básico (R$ 89) e Premium (R$ 199), definidos em `convex/lib/planos.ts`. Com a trava ligada (`ACESSO_EXIGE_PLANO`), só usa quem tem plano ativo ou resgatou um código (`convex/acesso.ts`). Ainda não há cobrança no código.

## Rodar na sua máquina

Você precisa de **Node 22.13 ou mais novo** e npm. Não precisa de conta no Convex para testar.

**1. Baixe e instale**

```bash
git clone https://github.com/Durannd/bora-comer.git
cd bora-comer
npm ci
```

**2. Ligue o backend** e deixe este terminal aberto. O comando cria um Convex local e grava a URL dele em `.env.local`.

```bash
CONVEX_AGENT_MODE=anonymous npx convex dev
```

**3. Em outro terminal, configure o login e crie a conta da demo**

```bash
npx @convex-dev/auth --web-server-url http://localhost:3000   # grava SITE_URL, JWT_PRIVATE_KEY e JWKS
npx convex run demoLogin:ensureAccount                        # cria a conta da demo
npx convex env set GEMINI_API_KEY sua-chave                   # recomendado
npx convex env set LINKS_SECRET teste-local                   # necessário para a vitrine/checkout
grep -q '^LINKS_SECRET=' .env.local || echo 'LINKS_SECRET=teste-local' >> .env.local
```

Os arquivos de login já estão prontos neste repositório. Se o segundo comando sugerir mudar `convex/auth.ts`, `convex/auth.config.ts` ou `convex/http.ts`, pode ignorar.

**4. Abra o site**

```bash
npm run dev
```

Acesse http://localhost:3000 e toque em **Ver a demo**. O primeiro acesso cria a Bora Comer com os dados de exemplo ([convex/seed.ts](convex/seed.ts)). Para recriar tudo do zero: `npx convex run seed:resetDemoOps`.

Para provar o Ravi Close, abra http://localhost:3000/loja/bora-comer, pergunte “tem burger vegetariano? quanto custa?” — a resposta deve dizer que ele existe, mas acabou — e gere um checkout. Acompanhe estoque, pagamentos e atribuição em `/vendas` dentro da demo.

### O que funciona sem cada chave

Nenhuma chave é obrigatória para abrir a demo na sua máquina. Cada serviço que falta desliga só a própria parte.

| Sem | Continua funcionando | Fica desligado ou simulado |
|---|---|---|
| Gemini (`GEMINI_API_KEY`) | Telas e dados de exemplo. Lia, Davi, Maya, Nina e Radar usam regras fixas | Conversa do Assistente, voz, imagens com IA, retrato do personagem e medição da Vera |
| Firecrawl (`FIRECRAWL_API_KEY`) | Concorrentes e criadores já cadastrados; com o Gemini, novidades pela busca do Google | Descoberta de concorrentes e criadores novos, eventos em páginas públicas |
| Resend (`AUTH_RESEND_KEY`) | Entrada na demo, com senha pública | Link de acesso por e-mail (em teste, use `AUTH_DEV_MAGIC_LINK_LOG`) |
| Resend (`RESEND_API_KEY`) | Alertas na tela de Avaliações e em Hoje | O e-mail do relatório e dos alertas fica registrado como simulado |
| Instagram (chave em Ajustes, ou `IG_USER_ID` e `IG_ACCESS_TOKEN` na demo) | Criar, aprovar, agendar e baixar posts | A publicação é simulada, com selo |
| Telegram (`TELEGRAM_*`) | O mesmo Assistente no site | O webhook responde 404 e nada é enviado |
| WhatsApp (`WHATSAPP_*`) | O mesmo Assistente no site e no Telegram | O webhook responde 404 e nada é enviado |
| Vercel Blob e Sandbox | Vídeo e imagens gerados no navegador ou, em desenvolvimento, [na sua máquina](#vídeo-sem-conta-na-vercel) | Em produção, vídeo e imagens gerados no servidor |

### Vídeo sem conta na Vercel

O botão de baixar em **Posts** gera o vídeo no próprio navegador, sem chave nenhuma.

A rota `/api/render`, que gera o arquivo sem abrir o navegador, também roda na sua máquina com `npm run dev`. Sem o Blob e o snapshot da Vercel, ela usa o Remotion local e grava em `.render-local/`, pasta que o git ignora. Só falta um segredo, criado por você. Passo a passo, com um pedido de teste pronto: [docs/render-servidor.md](docs/render-servidor.md#sem-conta-na-vercel-desenvolvimento).

**Para testar com o seu próprio negócio** sem serviço de e-mail, rode `npx convex env set AUTH_DEV_MAGIC_LINK_LOG 1`. O link de acesso aparece em `npx convex logs`. Nunca use essa opção em produção.

Todas as variáveis, com o lugar certo de cada uma, estão em [.env.example](.env.example).

## Cada tela do site e o seu código

O menu tem seis itens e está em [lib/nav.ts](lib/nav.ts). As telas ficam em `app/` e `components/`; as regras e os dados, em `convex/`.

| Tela no site | Rota | Tela (código) | Backend |
|---|---|---|---|
| Página inicial | `/` sem login | `app/page.tsx`, `components/app/landing.tsx`, textos em `lib/site.ts` | nenhum |
| Entrar | `/entrar` | `components/app/sign-in-screen.tsx` | `auth.ts`, `demoLogin.ts` |
| Cadastro | `/novo-negocio` | `app/novo-negocio/page.tsx` | `tenancy.ts`, `onboarding.ts` |
| **Hoje** | `/` com login | `components/app/home-gate.tsx`, `components/app/dashboard.tsx`, `components/sections/plano.tsx` | `actions.ts`, `maya.ts`, `davi.ts`, `alerts.ts`, `reports.ts` |
| **Avaliações** | `/escuta` | `app/escuta/page.tsx` | `signals.ts`, `lia.ts`, `ingest/` |
| **Posts** | `/estudio` | `app/estudio/page.tsx`, `components/studio/` | `posts.ts`, `nina.ts`, `render.ts`, `music.ts` |
| Posts: Fotos e vídeos | `/estudio?aba=biblioteca` | `components/studio/studio-library.tsx` | `media.ts`, `imageAi.ts` |
| Posts: Identidade da Casa | `/estudio?aba=identidade` | `components/studio/brand/` | `brand.ts` |
| Posts: Personagem | `/estudio?aba=personagem` | `components/character/` | `characters.ts`, `portraitsNode.ts`, `tts.ts` |
| Posts: Parcerias | `/estudio?aba=parcerias` | `components/sections/parcerias.tsx` | `parcerias.ts` |
| **Oportunidades** | `/inteligencia` | `components/sections/oportunidades.tsx` | `trends.ts`, `competitors.ts`, `vera.ts` |
| Oportunidades: Presença nas IAs | `/inteligencia?aba=ias` | `components/sections/visibilidade.tsx` | `vera.ts`, `seo.ts` |
| Oportunidades: Concorrentes | `/inteligencia?aba=concorrentes` | `components/sections/mercado.tsx` | `theo.ts`, `competitors.ts` |
| Oportunidades: Assuntos em alta | `/inteligencia?aba=tendencias` | `components/sections/tendencias.tsx` | `radar.ts`, `trends.ts`, `research.ts` |
| **Assistente** | `/copiloto` | `components/copilot/` | `copilot.ts`, `diary.ts` |
| **Ajustes**: Meu negócio | `/configuracoes` | `app/configuracoes/page.tsx` | `businesses.ts`, `integrations.ts`, `knowledge.ts`, `telegram.ts` |
| Ajustes: Equipe | `/configuracoes?aba=equipe` | `components/sections/equipe.tsx` | `team.ts` |
| Ajustes: Agentes de IA | `/configuracoes?aba=agentes` | `components/app/office-section.tsx` | `runs.ts`, `maya.ts` |
| Página pública do negócio | `/n/bora-comer` | `app/n/[slug]/page.tsx` | `businesses.ts`, `lib/publicPage.ts` |
| Textos para IAs e buscadores | `/llms.txt`, `/n/<slug>/llms.txt`, `/sitemap.xml`, `/robots.txt` | `app/llms.txt/`, `app/n/[slug]/llms.txt/`, `app/sitemap.ts`, `app/robots.ts` | `lib/publicPage.ts` |
| Link de WhatsApp com contagem | `/r/<código>` | `app/r/[code]/route.ts` | `links.ts`, `linksHttp.ts` |
| Prévia do Reel pelo chat | `/previa/<token>` | `app/previa/[token]/page.tsx` | `preview.ts` |

As rotas antigas `/plano`, `/mercado`, `/visibilidade`, `/tendencias`, `/parcerias`, `/equipe`, `/agentes` e `/ordens` só redirecionam para o lugar novo. Rotas internas: `/api/render` gera vídeo e imagem (exige segredo), `/api/m/<id>` entrega fotos com cache e `/ordens/<id>/imprimir` abre a ficha de uma ordem de serviço que já existe.

## Arquitetura

```mermaid
flowchart LR
  DONO(["Dono"]) --> SITE["Site: Next.js na Vercel"]
  DONO --> CHAT["Telegram e WhatsApp"]
  FONTES["Avaliações, Instagram, tendências, páginas públicas"] --> AG
  SITE <-->|"consultas em tempo real"| FUN["Convex: funções com login e papel"]
  CHAT -->|"webhook com segredo ou assinatura"| FUN
  FUN <--> DB[("Banco e arquivos")]
  FUN --> AG["Agentes"]
  CRON["Tarefas agendadas"] --> AG
  AG <--> GEM["Gemini"]
  AG --> DB
  FUN -->|"post aprovado"| TRAVA["Trava de promessas"]
  TRAVA --> IG["Instagram"]
  FUN -->|"pede o vídeo"| REN["/api/render: Remotion no Vercel Sandbox"]
  REN -->|"MP4 ou JPEG"| FUN
```

**Do pedido ao post publicado**

1. O dono pede um post no Assistente, no Telegram ou no WhatsApp.
2. A ação vira um cartão. Depois do OK, a Nina escolhe fotos reais da biblioteca e escreve o post.
3. O dono aprova e escolhe quando publicar.
4. O servidor gera o vídeo ou as imagens que faltam.
5. A trava confere se o texto promete algo que o dono não cadastrou. Se sim, o post não sai e o dono é avisado.
6. O post vai para o Instagram. Uma reserva no banco impede que ele saia duas vezes.

**Da avaliação à resposta**

1. A avaliação chega por um conector, sem o nome do cliente.
2. A Lia identifica o tema e escreve a resposta. Nota baixa gera um alerta.
3. O Davi junta os problemas que se repetem, e a Maya monta o plano da semana.
4. O dono aprova a resposta na tela ou pelo chat.

| Agente | Função | Código |
|---|---|---|
| Maya | Coordena os outros e monta o plano da semana | `convex/maya.ts` |
| Lia | Lê avaliações e escreve respostas | `convex/lia.ts` |
| Davi | Aponta o que pesa no negócio, com as avaliações como prova | `convex/davi.ts` |
| Theo | Pesquisa concorrentes | `convex/theo.ts` |
| Radar | Acha assuntos em alta | `convex/radar.ts` |
| Vera | Mede se as IAs citam o negócio | `convex/vera.ts` |
| Nina | Cria posts, Reels e carrosséis | `convex/nina.ts` |

Mais detalhes (módulos, tarefas agendadas, conectores e decisões) em [docs/arquitetura.md](docs/arquitetura.md).

## Mapa do repositório

```text
app/                rotas do Next.js (telas, página pública, links, render)
components/
  app/              estrutura do site, página inicial e cartões
  sections/         conteúdo de cada aba do menu
  studio/           editor de posts, Reels, identidade e biblioteca
  character/        criador do personagem 3D
  copilot/ plan/ three/ voice/ ui/
convex/             backend: tabelas, funções, agentes, crons e webhooks
  lib/              regras puras, sem banco, cobertas por testes
  ingest/           conectores de avaliações e SEO
  channels/         envio por Telegram e WhatsApp
hooks/ lib/         código compartilhado do site; lib/render/ gera vídeo e imagem
tests/              testes automáticos; tests/eval usa o modelo real
scripts/            preparo do render e do token do Instagram
docs/               arquitetura, integrações e modelo de negócio
```

## Segurança

- **Cada negócio só vê o que é seu.** As funções públicas conferem login, participação no negócio e papel ([convex/lib/tenancy.ts](convex/lib/tenancy.ts), [convex/lib/permissions.ts](convex/lib/permissions.ts)). As poucas exceções estão em uma lista, e [um teste](tests/tenancy-inventory.test.ts) falha se surgir uma função sem classificação.
- **O dono decide.** No Assistente, as ações pedem confirmação. Rodam direto só a edição de um post ainda não publicado, guardar uma preferência e os tipos de ação que o dono colocou no automático.
- **Texto de fora é dado, não ordem.** O que o Assistente lê de avaliações e páginas entra marcado como não confiável, e o modelo é instruído a não obedecer a esse conteúdo.
- **Chaves dos clientes cifradas** com AES-256-GCM e presas ao negócio. A tela mostra só os 4 últimos caracteres ([convex/lib/crypto.ts](convex/lib/crypto.ts)).
- **Webhooks fechados.** WhatsApp confere a assinatura da Meta, Telegram confere o segredo, e mensagens velhas ou repetidas são ignoradas.
- **Privacidade.** O autor da avaliação vira um código, e e-mail, telefone e @perfil saem do texto antes de gravar.
- **Custo limitado** por dia, por negócio ([convex/lib/protect.ts](convex/lib/protect.ts)).

## Testes

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

São mais de 2.000 testes, sem rede e sem chave. Eles cobrem separação entre negócios, papéis, trava de promessas, publicação sem repetir, Telegram, WhatsApp, cifra e horários. Os de `tests/eval` que usam o modelo real ficam pulados; para rodar, use `EVAL_REAL=1` e `GEMINI_API_KEY`.

O [CI](.github/workflows/ci.yml) roda os quatro comandos em Node 22 a cada push na `main` e em cada pull request.

## Publicar o seu

1. **Convex:** rode `npx convex deploy`. Depois configure as variáveis com `npx convex env set --prod NOME valor`: `SITE_URL`, `JWT_PRIVATE_KEY`, `JWKS`, `APP_URL`, `GEMINI_API_KEY`, `AUTH_RESEND_KEY`, `RESEND_FROM`, `INTEGRATIONS_KEY`, `LINKS_SECRET`, `RENDER_SECRET`, `SOLANA_RPC_URL` e `SOLANA_DEVNET_RPC_URL`. Se houver chave da CoinGecko, configure também `COINGECKO_API_KEY` e `COINGECKO_KEY_TYPE`; sem chave, o fluxo usa o endpoint público `simple/price` como fallback.
2. **Conta da demo:** `npx convex run --prod demoLogin:ensureAccount`.
3. **Vercel:** importe o repositório e defina `NEXT_PUBLIC_CONVEX_URL`, `LINKS_SECRET` e `RENDER_SECRET`. Os dois segredos têm o mesmo valor do Convex.
4. **Vídeo no servidor:** siga [docs/render-servidor.md](docs/render-servidor.md). Sem isso, o navegador gera o vídeo.
5. **Canais:** siga [docs/telegram.md](docs/telegram.md) e [docs/whatsapp.md](docs/whatsapp.md).

## Tecnologias

Next.js 16, React 19, Tailwind 4, Convex, Gemini, React Three Fiber, Remotion e Konva. Conectores: Instagram Graph API, Telegram Bot API, WhatsApp Cloud API, Google Places, PageSpeed, Firecrawl, Apify, Resend e YouTube.

## Mais documentos

[Arquitetura](docs/arquitetura.md) · [Modelo de negócio](docs/modelo-de-negocio.md) · [Pitch](docs/pitch.md) · [Real e simulado](docs/mocks-e-simulacoes.md) · [Horários por nicho](docs/horarios-por-nicho.md) · [Músicas do Instagram](docs/musica-instagram.md)
