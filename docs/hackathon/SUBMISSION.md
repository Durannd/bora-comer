# Ravi Close — material de submissão Long Tail Hackathon

> Arquivo de apoio para copiar/colar no Superteam Earn. Preencher URLs finais antes de enviar.

## Dados curtos

- **Nome:** Ravi Close
- **Trilha:** AI Agents
- **Tagline:** um agente que transforma conversa e marketing em pedido, pagamento Solana e receita atribuída.
- **Projeto existente?** Sim. A feature nova construída a partir de 1º/12/2026 é o **Ravi Close**: catálogo vivo, agente comprador, vitrine pública, checkout Solana Pay, cotação CoinGecko, confirmação onchain, recibo e painel de atribuição.
- **Repositório:** https://github.com/Durannd/bora-comer — branch `main` publicada com o Ravi Close e a rodada final de QA/hardening.
- **App/demo:** https://ravi-social.vercel.app — vitrine direta: https://ravi-social.vercel.app/loja/bora-comer
- **Vídeo:** `docs/hackathon/ravi-close-demo.mp4` (29s, sem áudio, com legendas). Subir em YouTube/Loom/X e colar o link público.
- **Prova onchain devnet:** https://explorer.solana.com/tx/5H3EawBX3VC1dqpRLyRkGhZnyEWyukamWzMu7aK7Z2EKXZrkxKLwhbedEtBEN8Rqa5uhuL622sRqdkJLG68juYWt?cluster=devnet — pagamento real de teste validado pelo backend antes de marcar o pedido como pago.

## Resposta curta para “what does it do?”

O Ravi Close fecha o loop entre marketing e receita para pequenos negócios. O dono mantém um catálogo vivo; o agente responde compradores usando somente fatos atuais; o comprador escolhe item e quantidade; o backend cria um checkout Solana Pay com cotação CoinGecko; a confirmação acontece por validação onchain; e o dono vê recibo, estoque e receita atribuída por canal, UTM, campanha, link e conversa.

A dor não é “aceitar cripto”. É perder vendas por demora/follow-up e não saber qual ação de marketing virou dinheiro. Solana é o trilho de liquidação programável; o produto é fechamento e atribuição de vendas.

## How Solana is used

Solana é central ao fluxo de checkout:

- cada pedido recebe uma referência aleatória de 32 bytes;
- o checkout gera URL/QR Solana Pay com recipient, amount, reference, label e message; para USDC inclui o mint do token; para SOL usa transferência nativa;
- o pagamento vai direto para o endereço público da carteira do negócio, sem custódia pelo Ravi;
- o backend consulta Solana RPC com `getSignaturesForAddress(reference)` e `getTransaction`;
- `pago` só é gravado depois de validar `meta.err`, account keys/reference, destinatário, mint quando houver e delta em unidades-base;
- devnet é usado na demo e mainnet é configurável para produção;
- estoque e recibo são reconciliados a partir da transação confirmada.

Arquivos principais: `convex/lib/solana.ts`, `convex/close.ts`, `app/checkout/[code]/checkout-client.tsx`.

## How the CoinGecko API is used

CoinGecko é a camada independente de mercado usada na conversão BRL → SOL/USDC:

- o fluxo prefere `onchain/simple/networks/solana/token_price/{address}` para preço de SOL wrapper/USDC em pools Solana, com liquidez/volume/timestamp;
- `simple/price` em `solana,usd-coin` com `usd,brl` fornece o câmbio de referência BRL e fallback; quando a API pública está saturada, GeckoTerminal/CoinGecko continua sendo a fonte do ativo e o câmbio usado fica identificado no pedido;
- chaves Demo/Pro ficam somente no Convex (`COINGECKO_API_KEY`, `COINGECKO_KEY_TYPE`);
- o pedido copia taxa, endpoint, timestamp, expiração e fonte da cotação para auditoria no recibo;
- cotação velha ou indisponível não vira preço inventado;
- a UI mostra a fonte real da cotação junto do valor, com CoinGecko/GeckoTerminal identificados.

Arquivos principais: `convex/lib/coingecko.ts`, `convex/close.ts`, `app/checkout/[code]/checkout-client.tsx`.

## Por que AI Agents

O agente faz trabalho real, não só responde texto:

1. mantém fatos comerciais atualizados a partir de declarações confirmadas pelo dono (“o vegetariano acabou”, “a batata baixou para 15”);
2. responde o comprador usando somente o catálogo vivo;
3. bloqueia respostas com preço/disponibilidade inventados;
4. monta checkout com quantidade, total/sinal e valor calculado no servidor;
5. confirma pagamento onchain e atualiza estoque/recibo/atribuição.

## Prova de proteção contra fatos falsos

A demo contém “Burger vegetariano” como `acabou`. No vídeo, o comprador pergunta “tem burger vegetariano? quanto custa?” e o agente responde que está cadastrado a R$ 34, mas acabou — sem trocar pelo burger de costela nem oferecer item indisponível. A venda confirmada decrementa estoque e, ao zerar, o item volta para a vitrine/agente como indisponível.

## Screenshots

- `docs/hackathon/ravi-close-vitrine.png`
- `docs/hackathon/ravi-close-checkout.png` — inclui “dados por CoinGecko API”
- `docs/hackathon/ravi-close-dono.png` — painel com estoque/atribuição
- `docs/hackathon/ravi-close-mobile.png`

## X post — rascunho

> Buildamos o Ravi Close para o Long Tail Hackathon: um agente que transforma conversa em pedido, gera checkout Solana Pay, usa cotação da CoinGecko, confirma o pagamento onchain e atribui a venda ao canal/campanha que trouxe o cliente. Sem custódia: o valor vai direto para a carteira do negócio. Demo em devnet + código aberto. @coingecko_api @superteam

Se couber/quiser, adicionar o link do vídeo e do repo em reply.

## Checklist antes de enviar

- [x] Backend Convex migrado e ativo na nova conta.
- [x] `LINKS_SECRET` igual no Convex e na Vercel.
- [ ] `COINGECKO_API_KEY`/`COINGECKO_KEY_TYPE` configurados se houver chave; sem chave, o fluxo usa `simple/price` público como fallback.
- [x] `SOLANA_RPC_URL`/`SOLANA_DEVNET_RPC_URL` configurados no deployment de produção.
- [x] Branch final mergeada/publicada na `main`.
- [x] Demo pública abre `/loja/bora-comer` e `/vendas` na demo.
- [ ] Vídeo enviado para URL pública.
- [ ] X post publicado e link adicionado ao formulário.
- [ ] Nenhuma chave real no repo, screenshots ou vídeo.
