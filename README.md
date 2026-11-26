# Boca a Boca

**Agentes de IA que escutam o que falam do seu negócio, mostram os gaps, acompanham tendências e movimentam o Instagram usando a mídia real da casa.**

> Hack Brasil 2026 · Trilha **Logística & automação**: automatizamos o fluxo de informação e de trabalho de marketing e reputação de pequenos negócios, com conectores autorizados e aprovação humana.

## O problema

- O feedback dos clientes está espalhado: Google, iFood, Instagram, Reclame Aqui. As tendências mudam toda semana.
- Em **59% dos pequenos negócios (76% dos MEIs), uma única pessoa cuida de todo o digital** (Sebrae, 2026). Ela não tem tempo de juntar tudo isso.
- **96% dos consumidores leem avaliações no Google**, e 9 em cada 10 descartam lugares com nota abaixo de 4. Mesmo assim, **restaurantes respondem só 24% delas**.
- 70% dos clientes já foram a um restaurante depois de vê-lo no Instagram. Um social media, porém, custa de R$ 800 a R$ 3.000 por mês.
- As ferramentas de IA que existem geram foto de comida com IA ("AI slop"), o que é ruim para a marca e arriscado pelo CDC (propaganda enganosa).

## A solução: seis agentes, um ciclo

| Agente | Faz o quê |
|---|---|
| **Lia** · Escuta | Lê avaliações, comentários e menções de todos os canais. Classifica sentimento e temas e escreve rascunhos de resposta. |
| **Theo** · Mercado | Pesquisa concorrentes locais em fontes públicas via **Firecrawl**: o que fazem melhor e que formatos postam. |
| **Davi** · Diagnóstico | Cruza as métricas (calculadas em código, não pelo LLM) com os concorrentes e aponta gaps, forças, oportunidades e ameaças, **com evidência**. |
| **Radar** · Tendências | Varre Google Trends BR, datas comerciais, clima (Open-Meteo), eventos e tendências do nicho. Dá nota e prazo a cada tendência. |
| **Maya** · Gerente | Coordena o ciclo e transforma diagnóstico e tendências num **plano da semana** curto e priorizado. |
| **Nina** · Estúdio | Assiste à biblioteca de fotos e vídeos **reais** do dono (Gemini multimodal), escolhe os melhores trechos e roteiriza o Reel: gancho, cortes, legenda, CTA, áudio e horário. |

Nada é publicado sem aprovação do dono. O escritório virtual do Painel mostra cada agente trabalhando em tempo real.

### Anti-slop: IA nos bastidores, comida de verdade na tela

- A Nina **só usa mídia da biblioteca do negócio** e nunca gera imagem de produto.
- A IA entra nas decisões: quais cortes usar, o gancho dos 3 primeiros segundos, o texto na tela, o CTA (WhatsApp para fugir da comissão, ou iFood), o áudio e o horário de postagem.
- Uma **trava determinística** sinaliza para revisão qualquer oferta citada na legenda (desconto, cupom, brinde) que não esteja no perfil do negócio.

### Radar de tendências

```
score = segurança × (0,30·velocidade + 0,30·relevância + 0,25·encaixe com a mídia do dono + 0,15·prazo)
```

- Abaixo de 0,7 de segurança de marca (tragédia, política, polêmica, marca de terceiro), a tendência é descartada. O dono vê o motivo.
- O "encaixe com a mídia" compara o que a tendência pede com o que existe na biblioteca. Uma tendência boa sem material para gravá-la vale menos.

### E o anti-bot? Coleta autorizada, sem scraping agressivo

Não brigamos com captcha. Cada fonte entra por um conector autorizado:

| Fonte | Demo | Produção |
|---|---|---|
| Google (próprio) | seed sintético | Business Profile API (OAuth do dono) |
| Google (concorrentes) | seed | Places API (nota e volume) |
| iFood | seed sintético | Merchant API Reviews (loja autorizada) |
| Instagram | seed | Graph API (comentários, menções, Business Discovery, publicação) |
| Sites e cardápios, eventos, buzz | **Firecrawl** (páginas públicas) | Firecrawl |
| Tendências | Google Trends RSS, Open-Meteo, calendário, YouTube Data API | igual |

Regras de LGPD:
- O autor de cada avaliação vira um pseudônimo estável.
- Guardamos só texto, nota e data.
- Não republicamos avaliações.
- **Na demo, todas as avaliações são sintéticas e o "Bora Comer" é um restaurante fictício.**

## Arquitetura

```
Conectores autorizados ──► Convex actions + crons ──► signals (normalizados, pseudonimizados)
   Lia (escuta) · Theo (mercado) · Radar (tendências) · Biblioteca de mídia (Gemini visão/vídeo)
                         └──► Davi (diagnóstico) ──► Maya (plano) ──► Nina (roteiro)
                                       └──► aprovação humana ──► agenda ──► publicação
```

- **Next.js 16 + React 19 + Tailwind 4 + shadcn/ui** no front.
- **Convex** no backend:
  - banco reativo: `useQuery` atualiza a tela sozinho quando um agente grava;
  - file storage para a biblioteca de mídia;
  - scheduler e crons: Radar a cada 6h, ciclo e relatório toda segunda às 8h, posts agendados;
  - actions para os agentes.
- **Gemini** (`gemini-3.1-flash-lite`) com saída JSON estruturada:
  - retry com backoff;
  - **fallback determinístico em cada agente**, para a demo não quebrar se o LLM cair.
- **Firecrawl** para pesquisa web e **Resend** para o relatório semanal por e-mail.
- Render 9:16:
  - preview montado no navegador a partir dos cortes;
  - com `SHOTSTACK_API_KEY`, render MP4 via Shotstack.
- Publicação:
  - simulada por padrão;
  - com `IG_USER_ID` e `IG_ACCESS_TOKEN`, usa a Instagram Graph API (`/media` → `/media_publish`).

Arquivos principais:
- `convex/schema.ts`: modelo de dados.
- `convex/{lia,theo,davi,radar,maya,nina}.ts`: os agentes.
- `convex/lib/`: lógica pura e testada (score de tendência, métricas, LGPD, conectores, agenda).
- `app/`: telas (Painel, Escuta, Mercado, Tendências, Plano, Estúdio, Negócio).

## Rodando localmente

Requisitos: Node 22+.

```bash
npm install
npx convex dev                          # cria o deployment (ou CONVEX_AGENT_MODE=anonymous para local sem login)
npx convex env set GEMINI_API_KEY ...   # opcional, mas recomendado
npx convex env set FIRECRAWL_API_KEY ...
npx convex env set RESEND_API_KEY ...
npm run dev                             # http://localhost:3000
```

Depois, no app:
1. Clique em **Criar demo Bora Comer**.
2. Suba fotos e vídeos em **Estúdio**.
3. Clique em **Rodar agentes**.

Veja `.env.example` para todas as variáveis.

```bash
npm test          # vitest: score de tendências, métricas, LGPD, RSS, agenda, relatório
npm run lint
npm run build
```

## Deploy

1. Rode `npx convex deploy` para o Convex Cloud e configure as variáveis com `npx convex env set --prod`.
2. Faça o deploy do front na Vercel com `NEXT_PUBLIC_CONVEX_URL` apontando para o deployment de produção.

## Próximos passos

- OAuth do Google Business Profile e do iFood Merchant API para ler e responder avaliações de verdade.
- Instagram Audio API (`/ig_audio`) para anexar áudio em alta autorizado aos Reels.
- Aprendizado com o desempenho dos posts, para recalibrar os pesos do Radar.
- Aprovação com um toque pelo WhatsApp.
- Página pública "Raio-X grátis" como isca de aquisição.

## Origem

Este repositório começou como um protótipo gerado no ChatGPT Sites (agentes Maya, Theo, Lia, Davi e Nina, pesquisa com Tavily + Gemini). Na branch `feat/boca-a-boca` ele foi reescrito em Next.js + Convex. A lógica e as travas anti-alucinação da pesquisa original foram portadas para `convex/theo.ts`.

Licença: MIT.
