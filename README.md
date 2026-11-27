# Boca a Boca

**Conector e orquestrador do trabalho digital de pequenos negócios.** Junta avaliações, concorrentes, tendências e a visibilidade em IA numa fila de trabalho única. Agentes de IA fazem o trabalho repetitivo e o dono só aprova.

> Hack Brasil 2026 · Trilha **Logística & automação**: o projeto move *informação e trabalho* de forma mais eficiente. Ele integra fontes heterogêneas por conectores autorizados, normaliza e pseudonimiza os dados, automatiza o fluxo até a ação (resposta, plano, post agendado e publicado) e mede o trabalho poupado.

## O problema: uma pessoa, quatro canais, nenhum tempo

- Em **59% dos pequenos negócios (76% dos MEIs), uma única pessoa cuida de todo o digital** (Sebrae, 2026).
- O feedback se espalha por Google, iFood, Instagram e Reclame Aqui. **96% dos consumidores leem avaliações no Google**, e **restaurantes respondem só 24% delas**.
- Um social media custa de R$ 800 a R$ 3.000 por mês. As ferramentas de IA baratas geram foto de comida com IA, o que é ruim para a marca e arriscado pelo CDC (propaganda enganosa).
- Cada vez mais clientes perguntam a uma IA "onde comer". O negócio não sabe se aparece nessas respostas, e quase nunca tem acesso a mexer em site.

## O fluxo automatizado

```
 Fontes (conectores autorizados)        Normalização                 Agentes                        Ação (com aprovação)
 ───────────────────────────────        ────────────                 ───────                        ────────────────────
 Google · iFood · Instagram ─────┐                                ┌─ Lia: escuta, respostas ─────► Resposta aprovada
 Reclame Aqui · Firecrawl (web) ─┼──► signals pseudonimizados ───┼─ Theo: concorrentes          ► Plano da semana (Maya)
 Google Trends · Open-Meteo ─────┤    (só texto, nota, data)     ├─ Davi: diagnóstico + evidência
 Calendário · YouTube ───────────┘                                ├─ Radar: tendências com score ► Post roteirizado (Nina)
 Gemini + Google Search ────────────► perguntas de cliente ──────┼─ Vera: visibilidade em IA      → agendado → publicado
 Biblioteca de mídia do dono ───────► visão (Gemini) ────────────┘                                → métricas → aprendizados ─┐
                                                                                                                            │
                          ◄────────────────────────── a Nina usa o que funcionou no próximo roteiro ◄─────────────────────┘
```

**Automação de verdade:**
- **Crons**: Radar a cada 6h, ciclo completo e relatório por e-mail toda segunda às 8h, e um vigia que encerra execuções presas.
- **Scheduler** para posts agendados.
- **Retry com backoff** e **fallback determinístico** em cada agente.
- **Idempotência**: aprovar duas vezes não duplica nada, e a publicação faz um claim atômico.
- **Trava de ciclo** e **orçamento diário** de chamadas.
- **Aprovação humana** antes de qualquer saída pública.

O Painel mostra o **trabalho poupado**: horas estimadas por tarefa, com as premissas visíveis.

## Agentes

| Agente | Faz o quê |
|---|---|
| **Lia** · Escuta | Classifica sentimento e temas e rascunha respostas com regras claras: cobrança pede número do pedido e não convida a voltar; não cita "direct" no Google; regionalismo dosado; nunca inventa fatos. |
| **Theo** · Mercado | Concorrentes locais em fontes públicas via **Firecrawl**, só com URLs validadas. Também procura microinfluenciadores locais. |
| **Davi** · Diagnóstico | Métricas calculadas em código (não pelo LLM). Gaps, forças e ameaças, com **evidência clicável** nas avaliações que motivaram cada ação. |
| **Radar** · Tendências | `score = segurança × (0,30·velocidade + 0,30·relevância + 0,25·encaixe com a mídia do dono + 0,15·prazo)`. Descarta tragédia, política e marca de terceiro, e mostra o motivo. |
| **Vera** · Visibilidade em IA | Pergunta ao Gemini como um cliente faria ("melhor hamburgueria no Mercês"), várias vezes. Mede a taxa de menção (intervalo de Wilson), o share of voice e as fontes citadas, e gera ações **fora do site**. Detalhes abaixo. |
| **Nina** · Estúdio | Assiste à biblioteca **real** do dono (Gemini multimodal) e roteiriza Reels: gancho, cortes, legenda, chamada, áudio e horário. Usa os aprendizados e escreve convites de collab com `#publi`. |
| **Maya** · Gerente | Orquestra o ciclo e monta o plano da semana com prioridade e prazo realista. |

### Anti-slop e travas determinísticas
- **Nenhuma imagem de comida gerada por IA.** Só mídia da biblioteca do negócio.
- **Base de conhecimento do dono**: ofertas vigentes, fatos, o que nunca dizer e a história da casa. Tudo isso entra nos prompts.
- **Trava anti-promessa** (`convex/lib/guards.ts`): desconto, cupom, "ganhe", "sem taxa", prazo de entrega etc. só passam se estiverem nas ofertas cadastradas.
- **Checagem prato × mídia**: alerta se a legenda cita um prato que nenhum corte mostra.
- **Filtro de clichês** ("chave de ouro", "canal oficial"…).

### Visibilidade em IA (GEO/AEO) sem acesso ao site
- Perguntas por intenção: descoberta, prato e atributo.
- N respostas por pergunta, porque as respostas de IA mudam a cada vez.
- O score usa só perguntas em que o cliente **não** cita o nome.
- A pergunta de marca é um indicador à parte e só conta se a IA citar um prato real do cardápio (checagem contra alucinação).
- Motor: Gemini com Google Search grounding, exibindo as Search Suggestions exigidas pelos termos. Se a cota de busca acabar, mede a **memória do modelo**, com rótulo na tela.
- Recomendações com responsável: Perfil da Empresa no Google, avaliações citando prato e bairro, listas locais, Shorts e consistência de cadastro.

### Loop de aprendizado
- Após publicar, coleta as métricas: Instagram Insights quando conectado. Na demo, uma simulação determinística **marcada como SIMULADO**.
- Os aprendizados exigem amostra mínima (5 posts, 2 por grupo). Exemplo: "Reels com som original: 1,5x acima da média".
- Esses aprendizados entram no próximo roteiro da Nina.

## O que é real hoje (sem maquiagem)

| Peça | Status na demo | Produção |
|---|---|---|
| Gemini (todos os agentes, visão, busca) | **Real**, com fallback | Real |
| Google Trends RSS, Open-Meteo, calendário | **Real** | Real |
| Firecrawl (concorrentes, criadores, eventos) | Real com `FIRECRAWL_API_KEY`; sem chave, exemplos rotulados | Real |
| Resend (relatório semanal) | Real com `RESEND_API_KEY`; sem chave, prévia "simulado" | Real |
| Avaliações do próprio negócio | Sintéticas, com selo "exemplo"; **reais** quando o dono conecta fontes em Negócio → Conectar fontes | Places API (5 avaliações + nota), Apify (Maps, Reclame Aqui, iFood), Instagram Graph; depois Google Business Profile (OAuth) e iFood Merchant API |
| Publicação no Instagram | Simulada sem conta; com token do dono (cofre) ou `IG_USER_ID`/`IG_ACCESS_TOKEN`: Reel (MP4), foto ou carrossel com os JPEGs dos slides do editor. Trava de promessas antes de publicar, respeita `content_publishing_limit`; automática só com "Publicação automática" ligada | Graph API com App Review |
| Analytics do Instagram | Só real: sem conta conectada o Painel pede para conectar (nenhum número). Sync diário (`instagram.sync`): seguidores, alcance 28d, por formato, melhores horários, top posts; atualiza as métricas dos posts publicados por nós | Graph API (`instagram_manage_insights`) |
| Render MP4 | Preview montado no navegador; Shotstack com `SHOTSTACK_API_KEY` | Shotstack |
| Métricas de posts | **Simuladas e rotuladas** | Instagram Insights |

Coleta autorizada:
- Nada de scraping contra captcha ou limites de plataforma.
- Firecrawl só em páginas públicas. Bloqueamos Google Maps, iFood, Instagram, Facebook, TikTok, X, TripAdvisor e Reclame Aqui, cujos termos proíbem coleta.
- A coleta de avaliações é um caminho **separado e explícito** (`convex/ingest/`): o dono cola a própria chave (Places API, token da Apify, token do Instagram), cifrada com AES-GCM (`INTEGRATIONS_KEY`). As citações do Theo continuam bloqueando esses domínios. Raspagem via Apify fica rotulada como "raspagem" na tela; a responsabilidade pelos termos de cada plataforma é de quem conecta.
- Env opcionais: `INTEGRATIONS_KEY` (base64 de 32 bytes, obrigatório para salvar chaves), `GOOGLE_PLACES_API_KEY`, `APIFY_TOKEN`, `PAGESPEED_API_KEY` (o PageSpeed sem chave tem cota 0).
- **LGPD**: o autor vira pseudônimo; guardamos só texto, nota e data; não republicamos avaliações.

## Stack

- **Next.js 16 + React 19 + Tailwind 4 + shadcn/ui**.
- **React Three Fiber**: escritório virtual 3D com os agentes ao vivo e radar 3D de tendências. No celular, o padrão é a lista.
- **Convex**:
  - banco reativo (a tela atualiza sozinha quando um agente grava);
  - file storage da mídia;
  - scheduler e crons;
  - actions dos agentes.
- **Gemini** com JSON estruturado, grounding no Google Search, retry e fallback.
- **Firecrawl** e **Resend**.
- **Testes**: `vitest`, 34 testes da lógica pura (score de tendência, visibilidade/Wilson, travas, métricas, LGPD, agenda, RSS, aprendizados).

Mapa do código:
- `convex/schema.ts`: modelo de dados.
- `convex/{lia,theo,davi,radar,vera,nina,maya}.ts`: os agentes.
- `convex/{posts,parcerias,knowledge,impact}.ts`: fluxo de posts, parcerias, base de conhecimento e trabalho poupado.
- `convex/lib/*`: lógica pura testada.
- `app/*`: as telas.
- `components/three/*`: 3D.

## Rodando localmente

```bash
npm install
CONVEX_AGENT_MODE=anonymous npx convex dev   # backend local (ou npx convex dev com login)
npx convex env set GEMINI_API_KEY ...        # recomendado
npm run dev                                   # http://localhost:3000
```

No app:
1. Clique em **Criar demo Bora Comer**.
2. Suba fotos e vídeos reais em **Estúdio**.
3. Clique em **Atualizar análise**.

Para medir a visibilidade, use **Visibilidade em IA → Medir agora**.

```bash
npm test   # vitest
npm run lint
npm run build
```

### Variáveis (no Convex: `npx convex env set NOME valor`)

| Variável | Para quê |
|---|---|
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_SEARCH_MODEL` | Agentes, visão e busca |
| `FIRECRAWL_API_KEY` | Concorrentes, criadores, eventos |
| `RESEND_API_KEY`, `RESEND_FROM`, `REPORT_DEFAULT_TO`, `APP_URL` | Relatório semanal |
| `YOUTUBE_API_KEY`, `SHOTSTACK_API_KEY`, `IG_USER_ID`, `IG_ACCESS_TOKEN` | Opcionais |
| `ADMIN_TOKEN` | **Demo pública**: exige token para recriar demo, apagar mídia e editar perfil ou base de conhecimento |
| `DAILY_BUDGET_UNITS` (padrão 300), `VISIBILITY_SAMPLES` (padrão 2) | Teto diário de custo e amostras por pergunta |

## Deploy
1. Rode `npx convex deploy` e configure as variáveis com `--prod`, incluindo `ADMIN_TOKEN` e um `DAILY_BUDGET_UNITS` baixo.
2. Publique o front na Vercel com `NEXT_PUBLIC_CONVEX_URL` apontando para o deployment de produção.
3. Deixe um ciclo já rodado antes da apresentação.

> ⚠️ **Segurança:** o commit `0aebb58` do protótipo original versionou `.dev.vars` com chaves reais. **Rotacione as chaves do Gemini e da Tavily** antes de deixar o repositório público. Se possível, também reescreva o histórico (`git filter-repo`).

## Roteiro do vídeo (3 min)
1. **0:00–0:20 — Dor.** Uma pessoa cuida de 4 canais, e só 24% das avaliações têm resposta.
2. **0:20–0:50 — Fluxo.** Conectores → sinais pseudonimizados → agentes → aprovação → ação. Dizer o que é real e o que é exemplo.
3. **0:50–1:40 — Demo.**
   - A reclamação "batata murcha" no iFood vira ação operacional, com o "Por quê?" mostrando a evidência.
   - A resposta é aprovada.
   - A tendência vira Reel com mídia real.
   - A trava barra uma oferta inventada.
4. **1:40–2:15 — Automação.** Escritório 3D ao vivo, crons, e-mail, retry, idempotência, orçamento.
5. **2:15–2:45 — Impacto.** Horas poupadas, Visibilidade em IA ("invisível em 12 de 12 respostas; quem aparece no seu lugar") e o loop de aprendizado.
6. **2:45–3:00 — Fechamento.** LGPD, termos de uso e próximos conectores (GBP, iFood Merchant).

## Próximos passos
- OAuth do Google Business Profile e da iFood Merchant API, para ler e responder avaliações de verdade.
- Multi-negócio com login (Convex Auth), modo agência/white-label, link de aprovação para o cliente e calendário mensal.
- Vera com 20+ perguntas, 5 amostras, vários motores (ChatGPT, Perplexity) e histórico semanal.
- Atribuição de pedidos (link e cupom do WhatsApp rastreados) para provar ROI.

## Origem
Começou como um protótipo do ChatGPT Sites (Maya, Theo, Lia, Davi e Nina com Tavily + Gemini). Na branch `feat/boca-a-boca` foi reescrito em Next.js + Convex. As travas anti-alucinação da pesquisa original foram para `convex/theo.ts`.

Licença: MIT.
