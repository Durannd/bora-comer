# Ravi Close — material de submissão Long Tail Hackathon

> Arquivo de apoio para copiar/colar no Superteam Earn. Preencher URLs finais antes de enviar.

## Dados curtos

- **Nome:** Ravi Close
- **Trilha:** AI Agents
- **Tagline:** an agent that turns conversation and marketing into an order, Solana payment and attributed revenue.
- **Projeto existente?** Sim. A feature nova construída a partir de 1º/12/2026 é o **Ravi Close**: catálogo vivo, agente comprador, vitrine pública, checkout Solana Pay, cotação CoinGecko, confirmação onchain, recibo e painel de atribuição.
- **Repositório:** https://github.com/Durannd/bora-comer — branch `main` publicada com o Ravi Close e a rodada final de QA/hardening.
- **App/demo:** https://ravi-social.vercel.app — vitrine direta: https://ravi-social.vercel.app/loja/bora-comer
- **Vídeo:** `docs/hackathon/ravi-close-demo.mp4` (93s, sem áudio, com legendas em inglês). Subir em YouTube/Loom/X e colar o link público.
- **Prova onchain devnet:** https://explorer.solana.com/tx/5UE8xb8SSHr5GbvSE4qZBdhvP7bBRGWSTrD7jyrwmqH88CAyPAQVdeJcy4kw9ZRTj4A5xjpHtEPLgNXWM27711WW?cluster=devnet — pagamento real de teste validado pelo backend antes de marcar o pedido como pago. Recibo público: https://ravi-social.vercel.app/checkout/tjo4islPKUL4nnem
- **Validação da jornada em produção:** checkout `tjo4islPKUL4nnem` → 0,015751458 SOL em devnet → status `pago`; estoque caiu de 37 para 36. A cotação veio da chave Demo da CoinGecko no endpoint onchain simples: 1 SOL ≈ R$ 317,43; liquidez ≈ US$ 15,6 bi; volume 24h ≈ US$ 1,66 bi; variação 24h ≈ -4,76%; market check `verificado`. Também já foi validado o fluxo conversacional “quero 2 molhos” → cartão do agente → checkout `5TnpA2mVGjE9fF00` → pagamento devnet → venda no canal `conversa`.

## Short answer for “what does it do?”

Ravi Close closes the loop between marketing and revenue for small businesses. The owner keeps a live catalog; the agent answers buyers using only current facts; when a buyer says “I want 2 portions”, the agent prepares an order card for confirmation; the backend creates a Solana Pay checkout with CoinGecko pricing and market check; payment is confirmed by onchain validation; and the owner sees receipt, inventory and revenue attributed by channel, UTM, campaign, link and conversation.

The pain is not “accepting crypto”. The pain is losing sales because follow-up is slow and not knowing which marketing action became money. Solana is the programmable settlement rail; the product is sales closing and revenue attribution.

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
- checkout turns those facts into a deterministic market check: incomplete market depth is labeled partial, weak liquidity/volume or high 24h movement is labeled attention, and healthy quotes are labeled verified;
- `simple/price` in `solana,usd-coin` with `usd,brl` provides the BRL reference rate and fallback; when the public API is saturated, GeckoTerminal/CoinGecko remains the asset-price source and the FX source used is identified on the order;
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
4. understands explicit intent in Portuguese or simple English (“quero 2 batatas” / “I want 2 batatas”), including contextual quantity-only follow-ups after an item is selected, and prepares a checkout card; the order is created only after the buyer clicks and passes deterministic stock/rate-limit validation;
5. uses CoinGecko market data to price the checkout and expose liquidity/volume/volatility conditions;
6. confirms payment onchain and updates inventory, receipt and attribution; the backend only records the `conversation` channel when the session contains a matching agent-generated checkout card.

## Proof of protection against false facts

The demo contains “Burger vegetariano” as sold out. In the video, the buyer asks whether it is available and the agent answers that it is registered at R$ 34 but sold out — without swapping it for another burger or offering an unavailable item. Confirmed sales decrement inventory; when stock reaches zero, the storefront and agent stop offering the item.

## Screenshots

- `docs/hackathon/ravi-close-vitrine.png`
- `docs/hackathon/ravi-close-conversa.png` — agente montando cartão de pedido antes do checkout
- `docs/hackathon/ravi-close-checkout.png` — recibo pago com market check e “Powered by CoinGecko API”
- `docs/hackathon/ravi-close-dono.png` — painel com estoque/atribuição
- `docs/hackathon/ravi-close-mobile.png`

## X post — rascunho

> Built Ravi Close for the Long Tail Hackathon: an agent that turns “I want 2 portions” into a confirmed order, Solana Pay checkout and attributed revenue. CoinGecko pricing powers a market check with liquidity, 24h volume, price movement and timestamp; the sale only closes after onchain validation. Non-custodial: funds go straight to the merchant wallet. Devnet demo + open source. @coingecko_api @superteam

Se couber/quiser, adicionar o link do vídeo e do repo em reply.

## Checklist antes de enviar

- [x] Backend Convex migrado e ativo na nova conta.
- [x] `LINKS_SECRET` igual no Convex e na Vercel.
- [x] `COINGECKO_API_KEY`/`COINGECKO_KEY_TYPE=demo` configurados no Convex prod; fallback público continua auditável.
- [x] `SOLANA_RPC_URL`/`SOLANA_DEVNET_RPC_URL` configurados no deployment de produção.
- [x] Branch final mergeada/publicada na `main`.
- [x] Demo pública abre `/loja/bora-comer` e `/vendas` na demo.
- [ ] Vídeo enviado para URL pública.
- [ ] X post publicado e link adicionado ao formulário.
- [ ] Nenhuma chave real no repo, screenshots ou vídeo.
