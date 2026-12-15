# Ravi Close — material de submissão Long Tail Hackathon

> Arquivo de apoio para copiar/colar no Superteam Earn. Preencher URLs finais antes de enviar.

## Dados curtos

- **Nome:** Ravi Close
- **Trilha:** AI Agents
- **Tagline:** an agentic commerce loop that turns marketing and conversation into Solana payment, attributed revenue and the next marketing decision.
- **Projeto existente?** Sim. A feature nova construída a partir de 1º/12/2026 é o **Ravi Close**: catálogo vivo, agente comprador web/Telegram, vitrine pública, checkout Solana Pay, cotação CoinGecko, confirmação onchain, recibo, painel de atribuição e leitura de vendas pelo copiloto do dono.
- **Repositório:** https://github.com/Durannd/bora-comer — branch `main` publicada com o Ravi Close e a rodada final de QA/hardening.
- **X handles do time:** PREENCHER antes de enviar
- **App/demo:** https://ravi-social.vercel.app — agente direto: https://ravi-social.vercel.app/agente/bora-comer — vitrine direta: https://ravi-social.vercel.app/loja/bora-comer
- **Vídeo:** `docs/hackathon/ravi-close-demo.mp4` (178s, sem áudio, com legendas em inglês). Subir em YouTube/Loom/X e colar o link público.
- **Prova onchain devnet:** https://explorer.solana.com/tx/52X93iiwa48MM8zg4cUfM3CjDLaa7SqosHqEPKJFgDT2MvtTuCuttMtkcxzsETvYQd7cKfD6Zzhhkh42NbXq2Lo8?cluster=devnet — venda iniciada pela conversa (“quero 1 molho”), validada pelo backend antes de marcar o pedido como pago. Recibo público: https://ravi-social.vercel.app/checkout/EgVOAqyUR5W45dF4
- **Validação da jornada em produção:** conversa “quero 1 molho” → cartão do agente → checkout `EgVOAqyUR5W45dF4` → 0,015378935 SOL em devnet → status `pago`; estoque caiu de 36 para 35 e a venda entrou no canal `conversa`. A cotação veio da chave Demo da CoinGecko no endpoint onchain simples: 1 SOL ≈ R$ 325,12; liquidez ≈ US$ 15,6 bi; volume 24h ≈ US$ 1,61 bi; variação 24h ≈ -0,55%; diferença da referência agregada ≈ 0,088%; market check `verificado`.
- **Validação do copiloto em produção:** a pergunta “quanto vendeu pela conversa esse mês?” acionou a ferramenta `vendas_e_atribuicao` e recebeu resposta de receita real atribuída à conversa — R$ 15,00 em 2 vendas confirmadas no momento do teste — sem expor dados pessoais do comprador.


## Copiar/colar rápido no formulário

**Project name:** Ravi Close

**One-line pitch:** an agentic commerce loop that turns marketing and conversation into Solana payment, attributed revenue and the next marketing decision.

**Live demo:** https://ravi-social.vercel.app/agente/bora-comer — Telegram entry: https://t.me/boracomer_bot?start=agente_bora-comer

**GitHub:** https://github.com/Durannd/bora-comer

**Demo video:** COLE_AQUI_A_URL_PUBLICA_DO_VIDEO

**CoinGecko role:** Ravi Close uses CoinGecko as market infrastructure for agentic commerce. The checkout prices BRL into SOL/USDC with `/onchain/simple/networks/solana/token_price/{address}`, including liquidity, 24h volume and 24h price movement; compares the onchain price with the aggregate `simple/price` reference; records endpoint, timestamp, source and market metrics on the order; changes behavior by shortening quote validity when confidence drops; and requires explicit acknowledgment before showing payment controls during attention states. The receipt shows “Powered by CoinGecko API”.

**How Solana is used:** Solana Pay is the settlement rail. Every order receives a random 32-byte reference and a QR/link with recipient, amount, reference, label and message. Payment goes directly to the merchant wallet, without custody. The backend verifies `getSignaturesForAddress(reference)` and `getTransaction`, validating recipient, reference, token mint and exact base-unit amount before writing `paid`. Devnet proof: https://explorer.solana.com/tx/52X93iiwa48MM8zg4cUfM3CjDLaa7SqosHqEPKJFgDT2MvtTuCuttMtkcxzsETvYQd7cKfD6Zzhhkh42NbXq2Lo8?cluster=devnet

**X handles:** PREENCHER

**Optional CoinGecko feedback:** The Demo key was enough to run the production flow, and the onchain simple endpoint is especially useful for payments because it returns price, liquidity, volume and movement together. A single endpoint also returning aggregate reference/FX, or clearer docs about Demo coverage for onchain routes, would make payment integrations easier.

## Short answer for “what does it do?”

Ravi Close closes the loop between marketing and revenue for small businesses. Ravi already plans and publishes real posts; now the owner keeps a live catalog, buyers talk to the sales agent on the web or through a Telegram deep link, “I want 2 portions” becomes a buyer-confirmed Solana Pay checkout with CoinGecko pricing and market check, payment is validated onchain, and the owner copilot can answer what sold by channel, UTM, campaign, link, post and conversation to guide the next marketing action.

The pain is not “accepting crypto”. The pain is losing sales because follow-up is slow and not knowing which marketing action became money. A classic Harvard Business Review study of online leads found that 23% of companies never answered the test lead, the average response time was 42 hours, and contacting within one hour made lead qualification nearly 7× more likely than waiting another hour. Solana is the programmable settlement rail; the product is sales closing and revenue attribution.

## How Solana is used

Solana is central to checkout and settlement:

- every order receives a random 32-byte reference;
- checkout generates a Solana Pay URL/QR with recipient, amount, reference, label and message; USDC includes the SPL mint and SOL uses native transfer;
- the merchant connects Phantom/Solflare by signing a message; the backend verifies the ed25519 signature before saving the public wallet address, and the mobile connection link is one-time/expiring. Manual public-address paste is only an advanced fallback — private keys and seed phrases are never requested;
- payment goes directly to the merchant's public wallet address, with no custody by Ravi;
- the backend queries Solana RPC with `getSignaturesForAddress(reference)` and `getTransaction`;
- `paid` is written only after validating `meta.err`, account keys/reference, recipient, mint when applicable and base-unit transfer amount;
- devnet is used for the demo and mainnet is configurable for production;
- inventory and receipt are reconciled from the confirmed transaction.

Arquivos principais: `convex/lib/solana.ts`, `convex/close.ts`, `app/checkout/[code]/checkout-client.tsx`.

## How the CoinGecko API is used

CoinGecko API is the market-data and risk layer behind every checkout, not a decorative integration:

- the flow prefers `onchain/simple/networks/solana/token_price/{address}` for wrapped SOL/USDC prices in Solana pools, requesting liquidity/reserve, 24h volume and 24h price movement;
- checkout turns those facts into a deterministic market check: incomplete market depth is labeled partial, weak liquidity/volume, high 24h movement or a relevant divergence between onchain and aggregate reference prices is labeled attention, and healthy quotes are labeled verified; the result changes behavior by automatically shortening quote validity when market confidence drops and requiring an explicit acknowledgment before the payment QR/link is revealed during attention states;
- `simple/price` in `solana,usd-coin` with `usd,brl` provides the BRL reference rate and final fallback; when the authenticated onchain route fails, GeckoTerminal/CoinGecko is tried first to preserve liquidity/volume/movement data, and the FX source used is identified on the order;
- Demo/Pro keys stay only in Convex (`COINGECKO_API_KEY`, `COINGECKO_KEY_TYPE`);
- every order copies rate, endpoint, timestamp, expiry, source, stale flag and market metrics for receipt audit;
- stale or unavailable market data never becomes invented pricing;
- the UI uses exact attribution with links: “Powered by CoinGecko API” and, when applicable, “On-chain data provided by GeckoTerminal”.

Arquivos principais: `convex/lib/coingecko.ts`, `convex/close.ts`, `app/checkout/[code]/checkout-client.tsx`.

## Why AI Agents

The agent does real work rather than merely answering text:

1. keeps commercial facts current from owner-confirmed statements (“the vegetarian burger sold out”, “the fries price dropped to 15”);
2. answers buyers using only the live catalog;
3. blocks responses with invented prices/availability;
4. has a deep public URL per merchant (`/agente/[slug]`) and a Telegram deep link (`t.me/boracomer_bot?start=agente_<slug>`) where the buyer talks directly to the agent; it understands explicit intent in Portuguese or simple English (“quero 2 batatas” / “I want 2 batatas”), including contextual quantity-only follow-ups after an item is selected, and prepares a checkout card; the order is created only after explicit buyer confirmation and passes deterministic stock/rate-limit validation;
5. uses CoinGecko market data to price the checkout, expose liquidity/volume/volatility conditions, compare the onchain price with the aggregate reference, decide how long the quote can remain open and require explicit acknowledgment before revealing payment controls in attention states;
6. confirms payment onchain and updates inventory, receipt and attribution; the backend only records the `conversation` channel when the session contains a matching agent-generated checkout card;
7. lets the owner ask the copilot what sold, which channel/link/post/campaign generated revenue and what to do next, using the same privacy-minimized sales data instead of treating clicks as sales.

## Proof of protection against false facts

The demo contains “Burger vegetariano” as sold out. In a live production test, the agent answered that it is registered at R$ 34 but sold out — without swapping it for another burger or offering an unavailable item. Judges can ask the same question in the public agent. Confirmed sales decrement inventory; when stock reaches zero, the storefront and agent stop offering the item.


## Feedback opcional sobre a CoinGecko API

A chave Demo foi suficiente para rodar o fluxo em produção e o endpoint onchain simples é especialmente útil para pagamentos porque traz preço, liquidez, volume e movimento em uma só chamada. Como melhoria, seria valioso ter um endpoint único que já trouxesse também uma referência agregada/FX ou documentação ainda mais explícita sobre a cobertura do plano Demo nas rotas onchain.

## Screenshots

- `docs/hackathon/ravi-close-vitrine.png`
- `docs/hackathon/ravi-close-conversa.png` — agente montando cartão de pedido antes do checkout
- `docs/hackathon/ravi-close-checkout.png` — recibo pago com market check e “Powered by CoinGecko API”
- `docs/hackathon/ravi-close-dono.png` — painel com estoque/atribuição

## X post

Versão principal, abaixo de 280 caracteres mesmo com um link encurtado pelo X:

> Built Ravi Close for the Long Tail Hackathon: an agentic commerce loop. Marketing brings buyers; web/Telegram agents turn “I want 2” into Solana Pay orders; CoinGecko controls quote risk; revenue guides the next post. Non-custodial. @coingecko_api @superteam

Anexar o vídeo ou incluir o link do vídeo/demo no próprio post. Se passar do limite na interface, postar o link em reply.

## Checklist antes de enviar

- [x] Backend Convex migrado e ativo na nova conta.
- [x] `LINKS_SECRET` igual no Convex e na Vercel.
- [x] `COINGECKO_API_KEY`/`COINGECKO_KEY_TYPE=demo` configurados no Convex prod; fallback público continua auditável.
- [x] `SOLANA_RPC_URL`/`SOLANA_DEVNET_RPC_URL` configurados no deployment de produção.
- [x] Branch final mergeada/publicada na `main`.
- [x] Repositório público confirmado: `Durannd/bora-comer`.
- [x] README tem quickstart do juiz, CoinGecko, Solana, setup, `.env.example`, 4 screenshots e escopo construído desde 1º/12.
- [x] Demo pública abre `/loja/bora-comer`, `/agente/bora-comer` e `/vendas` na demo.
- [ ] Vídeo enviado para URL pública.
- [ ] X handles reais preenchidos no formulário.
- [ ] Formulário Superteam enviado e confirmação guardada.
- [ ] X post publicado e link adicionado ao formulário.
- [x] Nenhuma chave real no repo, screenshots ou vídeo — scan textual de alta confiança limpo e frames/telas finais revisados visualmente.
