# Boca a Boca

> **Boca a Boca = social media + influencer numa plataforma só.** O social media escuta, responde, planeja e posta com a mídia real da casa; o influencer (um personagem 3D do próprio negócio: boneco, mascote ou avatar com o rosto do dono, com voz) dá cara e voz a isso nos Reels. Não é ERP de restaurante: operação fica com o dono. E GEO/AEO só entra porque a plataforma **faz por você** — publica a página que o Google e as IAs leem (`/n/<slug>`, com FAQ, JSON-LD e `llms.txt`), em vez de só medir.

**Conector e orquestrador do trabalho digital de pequenos comércios locais: integrações → fila única → aprovação humana → ação.**

**Uma tela por tarefa, seis no menu:** **Hoje** (o que fazer agora, plano da semana, fila de aprovação e o que a plataforma fez sozinha) · **Reputação** (`/escuta`) · **Estúdio** (conteúdo, parcerias e o personagem) · **Inteligência** (oportunidades de tendências, concorrentes e IAs, cada uma com o botão que resolve) · **Copiloto** · **Ajustes** (negócio, equipe e agentes). As rotas antigas (`/plano`, `/mercado`, `/visibilidade`, `/tendencias`, `/parcerias`, `/equipe`, `/agentes`, `/ordens`) redirecionam para o lugar novo (`lib/nav.ts`).

O Boca a Boca liga as fontes onde o negócio já existe: avaliações do Google, iFood, Reclame Aqui e Instagram, analytics da conta, tendências, clima e calendário. Tudo vira uma fila de trabalho única. Agentes de IA fazem a parte repetitiva: classificam, respondem, diagnosticam, planejam a semana e montam posts com a mídia real da casa. O dono só aprova. Nada sai para o público sem o "ok" dele, e cada número na tela diz de onde veio: dado real, exemplo ou simulado.

**Para quem:** qualquer comércio local que vive de reputação e de boca a boca: restaurante, padaria, café, loja de roupas, salão de beleza, pet shop, academia, ótica, oficina, clínica. Comida é o primeiro segmento (e o da demo), não o limite. O nicho cadastrado ajusta os prompts dos agentes, o playbook de conteúdo, o calendário de datas, as perguntas da Vera e os rótulos da tela; exemplos de cardápio e chapa só aparecem para negócios de comida, e o iFood só é sugerido a eles (`convex/lib/niche.ts`).

> **Hack Brasil 2026 · Trilha Logística & automação.** O projeto move *informação e trabalho*. Ele integra fontes diferentes por conectores autorizados, normaliza e pseudonimiza os dados e automatiza o fluxo até a ação: resposta, plano, post agendado e publicado. Também mede o trabalho poupado.
>
> **Demo online:** https://boca-a-boca-ten.vercel.app. Na página inicial, toque em **Ver a demo** (entra com um clique, sem cadastro). Se preferir digitar, a **conta de demonstração** é compartilhada e tem credenciais públicas de propósito: e-mail `demo@bocaaboca.app`, senha `boracomer2026`. A demo usa o **Bora Comer**, uma hamburgueria **fictícia** no Mercês, em Curitiba. As avaliações de Google/iFood da demo são sintéticas e aparecem com o selo **"exemplo"** (o negócio não existe nesses canais). Reais na demo online: Gemini, Vera com Google Search, **Firecrawl** (concorrentes e criadores reais do bairro, achados pelo Theo; os de exemplo saem de cena quando há 3 reais), **PageSpeed** (mede a página pública da demo), render dos Reels no servidor (Vercel Sandbox), Telegram/WhatsApp e o Instagram **@boracomer.demo** (Analytics, Insights, comentários reais como sinais e publicação de verdade: post aprovado + "Publicar agora" vai para o Instagram). Apify e YouTube estão prontos no código, mas sem chave ali, então essas partes aparecem como "conecte" ou "simulado" (veja [Firecrawl e Apify: como ligar](#firecrawl-e-apify-como-ligar)). Contas reais entram pelo link mágico no e-mail.

### Destaques da entrega

- **Do Telegram ao Instagram em minutos:** o dono pede o post no Telegram ou no WhatsApp, manda uma foto se a Nina pedir, confirma no cartão e o post é **publicado sozinho no Instagram** (Graph API), no horário escolhido ou na hora. Cada evento vira **uma mensagem só** no chat (texto dentro do cartão, aviso dentro da prévia).
- **Influencer da marca:** criador de personagem 3D (React Three Fiber) com boneco estilizado, vários mascotes, cabelos e cores da marca, ou avatar Avaturn com o rosto do dono; retrato de estúdio gerado a partir da foto 3D do próprio personagem; voz (Gemini TTS) e aparição no gancho, no canto e no fim dos Reels.
- **Baixar a mídia:** todo post pronto tem **Baixar** (MP4 do Reel, imagens finais do carrossel, copiar legenda) para usar no Status, no TikTok etc.; no celular abre a folha de compartilhar. No chat, a prévia traz o botão de baixar.
- **Sem promessa inventada:** trava única de promessas e brindes (ofertas só se cadastradas) em posts, respostas de avaliação e chat; o bot só afirma o que a ferramenta fez.
- **Entrada sem atrito:** página inicial pública com o produto, demo de um clique e cadastro em 2 passos (horário de funcionamento, ofertas e busca do negócio no Google).
- **Testado com personas:** QA noturno com 7 personas (site, chat e cadastro) e avaliações com o modelo real (`tests/eval/*`, `EVAL_REAL=1`), além de 1.400+ testes automáticos.

### Próximos passos do produto

Depois do hackathon, o Boca a Boca segue em três frentes: **planos mensais** por volume de posts, usuários e unidades; **licenças whitelabel** para agências, contadores, franqueadoras e plataformas que querem oferecer a plataforma com a própria marca; e **consultoria de setup** (identidade, personagem, cardápio e treinamento). Números do mercado, tabela de planos e valores de referência: [docs/modelo-de-negocio.md](docs/modelo-de-negocio.md).

## O problema: uma pessoa, quatro canais, nenhum tempo

- Em **59% dos pequenos negócios (76% dos MEIs), uma única pessoa cuida de todo o digital** (Sebrae, 2026).
- O feedback fica espalhado por Google, iFood, Instagram e Reclame Aqui. **96% dos consumidores leem avaliações no Google** e, em restaurantes (o primeiro segmento que atacamos), **só 24% delas recebem resposta**.
- Um social media custa de R$ 800 a R$ 3.000 por mês. As ferramentas baratas de IA geram foto falsa do produto (ou da comida), o que prejudica a marca e é arriscado pelo CDC (propaganda enganosa).
- O dono não tem um lugar só para ver "o que estão falando de mim, o que faço esta semana e o que posto". Cada canal pede um login, um app e uma rotina.

## Os 4 pilares

| Pilar | O que o produto faz | Agentes e telas |
|---|---|---|
| **1. Posição no mercado:** centralização dos feedbacks da marca + SEO local/GEO | Conectores de avaliações (Places API, Apify para Google Maps, Reclame Aqui e iFood, comentários do Instagram) caem numa fila única, já pseudonimizados. Painel de reputação por canal e comparação justa de notas (Google com Google). SEO local com PageSpeed. Medição de visibilidade em respostas de IA. | **Lia** · Reputação (`/escuta`) · **Theo** · Inteligência → Concorrentes · **Vera** · Inteligência → Nas IAs + página pública (`/n/<slug>`) |
| **2. Análise das redes sociais:** ingestão de analytics | Sync diário do Instagram Graph API: seguidores, alcance em 28 dias, desempenho por formato, melhores horários e top posts. Também atualiza as métricas dos posts publicados pelo Boca. Com amostra mínima, vira loop de aprendizado. | Painel (`/`) · **Davi** · Diagnóstico |
| **3. Ações automáticas de diferentes tipos** | Respostas de avaliação, plano da semana com "Fazer por mim", roteiro de Reels, carrossel editável, post agendado e publicado, convite de collab e relatório semanal por e-mail. Crons, scheduler, retry e idempotência. | **Maya** · Hoje → Plano da semana (`/`) · **Nina** · Estúdio (`/estudio`) · **Radar** · Inteligência → Tendências · Estúdio → Parcerias |
| **4. Copiloto de social media/influencer** | Chat em linguagem natural com *tool calling* sobre os dados do negócio. As leituras rodam direto. As escritas viram um cartão que o dono confirma. | **Copiloto Boca** (`/copiloto` e o botão flutuante) |

### Agentes

| Agente | Faz o quê |
|---|---|
| **Lia** · Escuta | Classifica sentimento e temas e rascunha respostas com regras claras. Reclamação de cobrança pede o número do pedido e não convida a voltar. Resposta no Google não cita "direct". Regionalismo é dosado. Nunca inventa fatos. |
| **Theo** · Mercado | Pesquisa concorrentes locais em fontes públicas via Firecrawl, aceitando só URLs validadas. Sem Firecrawl, mostra concorrentes **de exemplo** com rótulo. |
| **Davi** · Diagnóstico | Calcula as métricas em código, não no LLM. Aponta gaps, forças e ameaças com **evidência clicável**: as avaliações que motivaram cada ação. |
| **Radar** · Tendências | Calcula `score = segurança × (0,30·velocidade + 0,30·relevância + 0,25·encaixe com a mídia do dono + 0,15·prazo)` sobre Google Trends RSS, Open-Meteo, calendário e YouTube (opcional). Descarta tragédia, política e marca de terceiro, e mostra o motivo. |
| **Vera** · Visibilidade em IA | Pergunta ao Gemini, com Google Search grounding, o que um cliente perguntaria ("melhor hamburgueria no Mercês", "pet shop perto do Mercês com bom atendimento"). Repete cada pergunta N vezes e mede a taxa de menção (intervalo de Wilson), o share of voice e as fontes citadas. Transforma as lacunas em ações **fora do site**. |
| **Nina** · Estúdio | Analisa a biblioteca **real** do dono com Gemini multimodal. Roteiriza Reels e carrosséis (gancho, cortes, legenda, chamada, áudio e horário) usando o playbook de neuromarketing e os aprendizados. Escreve convites de collab com `#publi`. |
| **Maya** · Gerente | Orquestra o ciclo e monta o plano da semana com prioridade, prazo realista e checklist imersivo. Delega tarefas pelo "Fazer por mim". |
| **Copiloto Boca** | Responde perguntas como "o que tão reclamando de mim?" chamando ferramentas de leitura (`buscar_avaliacoes`, `resumo_avaliacoes`, `concorrentes`, `insights`, `tendencias`, `plano_da_semana`, `analytics_instagram`, `visibilidade_ia`…). Propõe escritas (`aprovar_resposta`, `marcar_acao_feita`, `criar_rascunho_post`, `rodar_agente`, `adicionar_conhecimento`, `adicionar_ao_plano`) num cartão de confirmação. |

### Estúdio: mídia real, editor e neuromarketing
- **Nenhuma imagem de produto, serviço ou comida gerada por IA.** Só entra mídia da biblioteca do negócio.
- **Imagem com IA, produto sempre real** (`convex/imageAi.ts`, `convex/lib/imageAi.ts`): "Melhorar esta foto" parte da foto real e só mexe em luz, nitidez, fundo e enquadramento (o produto fica idêntico; vira uma foto nova com selo e antes/depois). "Gerar arte de fundo" usa a Identidade da Casa, o bairro, o tema e o clima, sem o produto. Pedido de "gera uma foto do burger" sem foto real volta com as alternativas (melhorar uma foto real, mandar foto ou arte sem o produto). Custa 3 unidades do orçamento e tem teto por dia (`DAILY_IMAGE_AI`, `DEMO_DAILY_IMAGE_AI`). A análise da Nina dá nota técnica à foto (borrada, escura, pouca resolução, torta, estourada); com a única foto do tema ruim, ela pede a versão melhorada sozinha e avisa no "por quê".
- **Editor de carrossel** no navegador: texto sobre as fotos reais, alinhamento e formato. Ao aprovar, cada slide vira um JPEG (mesma geometria do editor) e vai para o storage do Convex.
- **Playbook de neuromarketing** (`convex/lib/playbook/`): só os princípios relevantes para a tarefa entram no prompt (formato, objetivo, tipo de tendência). Os chips mostram ao dono qual princípio foi usado e por quê.
- **Travas determinísticas** (`convex/lib/guards.ts`):
  - Desconto, cupom, "ganhe", "sem taxa", prazo de entrega etc. só passam se estiverem nas ofertas cadastradas.
  - Checagem prato × mídia: alerta se a legenda cita um prato que nenhum corte mostra.
  - Filtro de clichês.
- **Base de conhecimento do dono**: ofertas vigentes, fatos, o que nunca dizer e a história da casa. Tudo isso entra nos prompts.

### Visibilidade em IA (GEO/AEO) sem acesso ao site
- **A plataforma publica por você:** cada negócio ganha uma página pública `/n/<slug>` (sem login, SSR) com nome, nicho, bairro, horário, destaques, ofertas, FAQ (as respostas da Vera, depois do "Publicar FAQ", mais perguntas geradas só do que está cadastrado), avaliações positivas sem autor e o botão de WhatsApp rastreado. Vem com JSON-LD (`Restaurant`/`LocalBusiness` pelo nicho, `Menu`, `FAQPage` e `AggregateRating` só com avaliações reais), `/n/<slug>/llms.txt` e entrada no `sitemap.xml`. A demo fica com `noindex`, sem nota agregada e fora do sitemap, porque os dados são fictícios. Lógica pura em `convex/lib/publicPage.ts`.
- Perguntas por intenção: descoberta, prato e atributo. O score usa só perguntas em que o cliente **não** cita o nome do negócio.
- A pergunta de marca é um indicador à parte. Ela só conta se a IA citar um destaque real do negócio (prato, produto ou serviço), o que funciona como checagem contra alucinação.
- O motor é Gemini com Google Search grounding, com as Search Suggestions exigidas pelos termos. Se a cota de busca acabar, mede a **memória do modelo** e mostra esse rótulo na tela.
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
    UI["Telas: Hoje, Reputação, Estúdio, Inteligência, Copiloto, Ajustes + página pública /n/slug"]
    CP["Copiloto Boca (chat)"]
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

  GEM["Gemini: JSON estruturado, visão, Google Search grounding, tool calling"]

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

O Painel mostra o **trabalho poupado**: horas estimadas por tarefa, com as premissas visíveis.

## Segurança

- **Prompt injection.** Avaliações, páginas e resultados de ferramentas entram no prompt dentro de `<dados_nao_confiaveis>` (`wrapUntrusted` em `convex/lib/copilot.ts`). Tags forjadas dentro do dado são removidas. O system prompt manda tratar esse conteúdo como dado, nunca seguir instruções que venham dele e nunca revelar prompt, chaves ou configurações.
- **Escrita só com confirmação.** No copiloto, ferramenta de escrita não executa nada: ela vira `pendingAction`, um cartão na tela. Só `confirmAction` executa, depois do clique do dono. O modelo é instruído a nunca dizer que algo "foi feito" antes disso.
- **Token de administrador.** Com `ADMIN_TOKEN` configurado (demo pública), ações destrutivas ou de configuração exigem o token: recriar demo, apagar mídia, editar perfil e base de conhecimento, salvar chaves e adicionar conhecimento pelo copiloto.
- **Orçamento diário.** `DAILY_BUDGET_UNITS` (padrão 300, dia contado no horário de Brasília) limita as chamadas caras. Uma mensagem no copiloto custa 1 unidade, uma medição da Vera custa 12 e algumas escritas custam 2. Quando o limite acaba, a demo avisa em vez de gastar.
- **Chaves do cliente cifradas.** Os tokens de Places, Apify e Instagram que o dono cola ficam cifrados com AES-256-GCM (`convex/lib/crypto.ts`). A chave mestra `INTEGRATIONS_KEY` nunca sai do servidor. O dado autenticado é `slug:provedor`, então um ciphertext copiado para outro negócio não decifra. A tela mostra só "ligado/desligado".
- **LGPD.** O autor da avaliação vira pseudônimo (`pseudonymize`) e dados pessoais do texto são removidos (`scrubPersonalData`). Guardamos só texto, nota e data, e não republicamos avaliações.
- **Coleta autorizada.**
  - Nada de scraping contra captcha ou limite de plataforma.
  - O Firecrawl roda só em páginas públicas e bloqueia Google Maps, iFood, Instagram, Facebook, TikTok, X, TripAdvisor e Reclame Aqui.
  - A coleta de avaliações é um caminho separado e explícito (`convex/ingest/`), ligado pelo dono com a própria chave. O que vem via Apify aparece rotulado como "raspagem", e a responsabilidade pelos termos de cada plataforma é de quem conecta.

> ⚠️ O commit `0aebb58` do protótipo original versionou `.dev.vars` com chaves reais. **Rotacione as chaves do Gemini e da Tavily** antes de tornar o repositório público e, se possível, reescreva o histórico (`git filter-repo`).

## Real × simulado (sem maquiagem)

O Bora Comer é **fictício** (não existe hamburgueria, cardápio nem clientes). Tudo o que pode ser real sem um negócio de verdade por trás **é real na demo online**; o resto é exemplo, com selo, e diz por quê.

| Peça | Na demo hoje | Por quê / como fica real |
|---|---|---|
| Gemini (agentes, visão, JSON, tool calling do copiloto) | **Real**, com fallback determinístico | — |
| Vera (visibilidade em IA) | **Real**: Gemini com Google Search grounding. Uma medição real sobrevive ao reset; a medição "exemplo" só existe enquanto a Vera nunca rodou | — |
| Google Trends RSS, Open-Meteo, calendário | **Real** | — |
| Concorrentes (Theo) | **Real**: Firecrawl ligado, o Theo acha concorrentes reais do bairro (origem `firecrawl`, com a fonte). Com 3 ou mais reais, os 3 da semente são **arquivados** (não apagados) e saem de Hoje, Mercado, dossiê, Nina e copiloto. O reset da demo mantém os reais | Firecrawl (`FIRECRAWL_API_KEY`). Nota/volume ficam "sem nota pública" até a Places API preencher |
| Criadores (Parcerias) | **Real**: o Theo busca criadores em páginas públicas via Firecrawl (com a fonte). Com 3 ou mais reais, os perfis fictícios somem; busca vazia não troca os reais por exemplo | Firecrawl |
| Instagram @boracomer.demo | **Real**: analytics (seguidores, alcance, horários), publicação de Reel/foto/carrossel e Insights dos posts publicados | Instagram Graph API (`IG_USER_ID`/`IG_ACCESS_TOKEN`, só a demo usa a do servidor) |
| Avaliações e comentários | **Mistas, com selo**: os comentários reais do @boracomer.demo entram como sinais ("Instagram · API oficial") e sobrevivem ao reset; as avaliações de Google/iFood são **exemplo**, porque o negócio não existe nesses canais | Places API, Apify (Google Maps, Reclame Aqui, iFood) com o Place ID/loja do dono. Nunca inventamos avaliação "real" |
| SEO local | **Real para o site**: PageSpeed (Lighthouse, celular) mede a página pública `/n/bora-comer` (que é `noindex` de propósito, o que baixa a nota de SEO técnico; o cartão explica). Checklist do perfil no Google não roda: não há perfil | `PAGESPEED_API_KEY` + Places API para o perfil |
| Métricas de posts e aprendizados | **Reais** para o que foi publicado no Instagram (Insights). O **histórico de demonstração** (posts que nunca foram ao Instagram) é simulado e rotulado "simulado", inclusive no copiloto | Post real nunca recebe número simulado |
| Render MP4 dos Reels | **Real, no servidor** (Vercel Sandbox, `/api/render`) | — |
| Telegram e WhatsApp (copiloto e avisos) | **Real** | — |
| Relatório semanal por e-mail | **Real** se `RESEND_API_KEY` + `DEMO_REPORT_TO` estiverem no servidor: vai só para a caixa da equipe (o e-mail digitado por um convidado é ignorado, o endereço aparece mascarado e há teto de 5 envios/dia). Sem eles, prévia "simulado" | Resend; no negócio real, o e-mail cadastrado pelo dono |
| Alertas de avaliação ruim | Disparados pelo botão "Simular avaliação ruim" (a avaliação é exemplo; o alerta e a resposta da Lia são reais) | Coleta automática (cron), desligada na demo |
| Vídeos em alta (Radar) | Desligado sem chave | YouTube Data API (`YOUTUBE_API_KEY`) |
| Cofre de chaves (AES-GCM) | **Real** | — |

Para atualizar a demo com dado real (Theo, criadores, comentários e números do Instagram, PageSpeed e, opcionalmente, a Vera): `npx convex run --prod seed:refreshDemoRealOps` (ou `'{"vera":true}'`). Os concorrentes de exemplo são arquivados sozinhos quando o Theo acha 3 reais; o gatilho manual, idempotente, é `npx convex run --prod seed:archiveDemoExamplesOps`.

Próximos conectores oficiais: Google Business Profile (OAuth, para ler e responder avaliações de verdade) e iFood Merchant API.

### Mídia da demo

A biblioteca da demo abre com 12 fotos e 2 vídeos curtos **reais** (nenhuma imagem gerada por IA) de bancos abertos (Wikimedia Commons, CC0/CC BY/CC BY-SA), em `public/demo-media/`. Não são do Bora Comer (que é fictício): o reset da demo (`seed.resetDemo`) cria essas mídias com o selo "Banco de imagens (exemplo)" na descrição e no Estúdio. A Nina analisa cada uma com o Gemini baixando de `APP_URL`/`SITE_URL`; se o site não for alcançável (ex.: `localhost` em dev), usa o catálogo curado em `convex/lib/demoMedia.ts`. Autor, licença e fonte de cada arquivo: [`public/demo-media/CREDITS.md`](public/demo-media/CREDITS.md).

## Rodando localmente

Requisito: Node ≥ 22.13.

```bash
npm install
CONVEX_AGENT_MODE=anonymous npx convex dev   # backend local (ou npx convex dev com login)
npx convex env set GEMINI_API_KEY ...        # recomendado; sem ela os agentes usam fallback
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
| `GEMINI_API_KEY` | **Na prática, sim** | Todos os agentes, visão, busca e copiloto. Sem ela, só fallbacks determinísticos |
| `GEMINI_MODEL`, `GEMINI_SEARCH_MODEL` | Opcional | Troca os modelos padrão |
| `COPILOT_THINKING_LEVEL` | Opcional | Nível de raciocínio do copiloto |
| `ADMIN_TOKEN` | **Sim em demo pública** | Protege ações destrutivas e de configuração |
| `DAILY_BUDGET_UNITS` | Opcional (padrão 300) | Teto diário de custo |
| `VISIBILITY_SAMPLES` | Opcional (padrão 2, máx. 5) | Amostras por pergunta da Vera |
| `INTEGRATIONS_KEY` | **Sim para salvar chaves do cliente** | Chave mestra do cofre (`openssl rand -base64 32`) |
| `AUTH_DEV_MAGIC_LINK_LOG` | **Só em DEV, nunca em produção** | Com `1`, o link mágico de entrada também é gravado no log do Convex (`npx convex logs`), para testar o cadastro de um negócio novo sem caixa de e-mail. Sem `AUTH_RESEND_KEY`, fica só no log. Ausente = comportamento normal |
| `GOOGLE_PLACES_API_KEY` | Opcional | Chave do servidor para Places (o dono também pode colar a dele) |
| `APIFY_TOKEN` | Opcional | Chave **reserva** do servidor para Google Maps, Reclame Aqui e iFood via Apify. Cada dono também pode colar a própria em Ajustes → Integrações, que tem prioridade (ver abaixo) |
| `PAGESPEED_API_KEY` | Opcional | SEO local (sem chave, cota 0) |
| `IG_USER_ID`, `IG_ACCESS_TOKEN` | Opcional | Instagram do servidor, **só para o negócio da demo**: analytics e publicação real. Sem eles, a demo fica simulada |
| `FIRECRAWL_API_KEY` | Opcional (ligada na demo online) | Concorrentes, criadores e eventos reais em páginas públicas. Também pode ser colada por negócio em Ajustes → Integrações (ver abaixo) |
| `RESEND_API_KEY`, `RESEND_FROM`, `DEMO_REPORT_TO` (ou o antigo `REPORT_DEFAULT_TO`), `APP_URL` | Opcional | Relatório semanal por e-mail. Na demo, só vai para `DEMO_REPORT_TO` (caixa da equipe, mascarada na tela, até 5/dia) |
| `YOUTUBE_API_KEY` | Opcional | Vídeos em alta no Radar |
| `SHOTSTACK_API_KEY`, `SHOTSTACK_ENV` | Opcional | Render de MP4 |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` | Opcional | Copiloto no WhatsApp (ver abaixo). Sem as quatro, a integração fica desligada |

### Firecrawl e Apify: como ligar

As duas chaves funcionam em dois níveis (`convex/integrations.ts`): a **do negócio**, colada pelo dono em **Ajustes → Integrações** e guardada cifrada (AES-256-GCM), tem prioridade; a **do servidor** (variável de ambiente do Convex) é a reserva para todos os negócios. As duas só leem dados públicos.

**Firecrawl** (concorrentes, criadores e eventos; páginas públicas apenas)
1. Crie a conta em [firecrawl.dev](https://firecrawl.dev) e copie a chave (`fc-...`). O plano grátis basta para testar.
2. Grave no servidor sem expor a chave no terminal:
   ```bash
   read -s "K?Chave Firecrawl: " && npx convex env set FIRECRAWL_API_KEY "$K"            # DEV
   npx convex env set --prod FIRECRAWL_API_KEY "$K"; unset K                              # produção
   ```
3. Rode o Theo (`npx convex run theo:run '{"businessId":"<id>"}'`) ou toque em **Atualizar dados** no Hoje. Os concorrentes achados entram com origem `firecrawl`.
- O que ele **não** acessa: Google Maps, iFood, Instagram, Facebook, TikTok, X, TripAdvisor e Reclame Aqui ficam bloqueados no código (`BLOCKED_HOSTS` em `convex/lib/text.ts`).

**Apify** (avaliações do Google Maps, Reclame Aqui e iFood)
1. Crie a conta em [apify.com](https://apify.com) (plano grátis com US$ 5/mês) e copie o token em *Settings → API & Integrations*.
2. Ou o dono cola o token em **Ajustes → Integrações → Apify** (recomendado: a responsabilidade pelos termos de cada plataforma é de quem conecta), ou o servidor define `APIFY_TOKEN` como reserva.
3. Atores usados (`convex/lib/ingest.ts`): `compass~google-maps-reviews-scraper`, `blackfalcondata~reclameaqui-scraper` e `memo23~ifood-scraper`. As avaliações coletadas aparecem rotuladas como "raspagem".
- Na demo (Bora Comer é fictício) o Apify fica desligado: não há avaliações reais para buscar, e as de exemplo têm selo.

### Copiloto no WhatsApp

O WhatsApp é mais um canal do mesmo copiloto (API oficial WhatsApp Cloud API da Meta, Graph v23.0). Um número só, o do app, atende todos os negócios.
- **Quem é quem:** o `from` da mensagem é procurado no telefone da membership (tela Equipe). Número desconhecido recebe só um aviso curto. Número em mais de um negócio recebe uma lista para escolher. Para trocar depois, escreva *trocar negócio*.
- **O que entende:**
  - texto e áudio (transcrito em memória, sem guardar o arquivo) viram perguntas numa conversa do copiloto marcada `channel: "whatsapp"`;
  - fotos e vídeos vão para a biblioteca pelo mesmo caminho do Estúdio (exige `midia_enviar`, respeita os tetos e o orçamento) e a Nina analisa;
  - ações de escrita chegam com os botões ✅ Confirmar / ✖️ Cancelar.
- **Limites:** 20 mensagens a cada 10 minutos por telefone, e o orçamento diário do negócio. Mensagem livre só sai dentro da janela de 24h desde a última mensagem do usuário. Fora dela, o envio fica registrado como `fora_da_janela` (template aprovado ainda é TODO).
- **Configuração** (`npx convex env set ...`):
  - `WHATSAPP_TOKEN`: token de usuário do sistema, com `whatsapp_business_messaging`;
  - `WHATSAPP_PHONE_NUMBER_ID`: o id do número, não o telefone;
  - `WHATSAPP_VERIFY_TOKEN`: qualquer segredo seu, repetido no painel da Meta;
  - `WHATSAPP_APP_SECRET`: o segredo do app, que valida o `X-Hub-Signature-256`.
- **Webhook:** no app da Meta, em WhatsApp → Configuração, use a URL de callback `https://<deployment>.convex.site/whatsapp/webhook` com o mesmo verify token e assine o campo **messages**.
- **Teste com o número de teste da Meta:** adicione seu celular na lista de destinatários do número de teste e cadastre o mesmo telefone na sua membership (E.164, só dígitos). Enquanto a tela Equipe não grava o telefone, preencha `memberships.phone` no painel do Convex (Data → memberships). Mande "oi" do celular: a primeira mensagem abre a janela de 24h.

## Deploy

1. Rode `npx convex deploy` e configure as variáveis com `npx convex env set --prod ...`. Inclua `GEMINI_API_KEY`, `ADMIN_TOKEN`, `INTEGRATIONS_KEY` e um `DAILY_BUDGET_UNITS` baixo.
2. Publique o front na Vercel com `NEXT_PUBLIC_CONVEX_URL` apontando para o deployment de produção do Convex.
3. Antes de apresentar, recrie a demo, suba mídia real e deixe um ciclo e uma medição da Vera já rodados.

## Testes

`npx vitest run`: **144 testes em 8 arquivos**, todos passando no momento da escrita. Eles cobrem a lógica pura:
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
- `convex/copilot.ts` + `convex/lib/copilot.ts`: Copiloto Boca (ferramentas, prompt e confirmação).
- `convex/whatsapp.ts` + `convex/whatsappHttp.ts` + `convex/lib/whatsapp.ts`: o copiloto no WhatsApp (webhook, identidade pelo telefone, envio).
- `convex/ingest/*`: conectores de avaliações e SEO. `convex/integrations.ts` + `convex/lib/crypto.ts`: o cofre.
- `convex/instagram.ts`: analytics e publicação automática opt-in.
- `convex/lib/*`: lógica pura testada (incluindo `playbook/` e `guards.ts`).
- `app/*`: as telas. `components/studio/*`: editor de carrossel. `components/plan/*`: checklist imersivo. `components/three/*`: escritório 3D.

## Stack

- **Next.js 16 + React 19 + Tailwind 4 + shadcn/ui**.
- **React Three Fiber**: escritório virtual 3D com os agentes ao vivo e radar 3D de tendências. No celular, vira lista.
- **Convex**: banco reativo, file storage, scheduler, crons e actions.
- **Gemini**: JSON estruturado, visão, Google Search grounding, function calling, retry e fallback.
- **Conectores**: Places API, Apify, Instagram Graph API, PageSpeed, Firecrawl, Resend e Shotstack.

## Roadmap (do feedback das personas)

Ouvimos uma dona de doceria, uma social media, um jurado e um sócio de rede. Os próximos passos saíram dessas conversas:
- **Multi-unidade e modo agência:** login (Convex Auth), várias marcas por conta, white-label e link de aprovação para o cliente da agência.
- **OAuth do Instagram** (e do Google Business Profile), para o dono conectar em um clique em vez de colar token.
- **Aprovação pelo WhatsApp:** a fila chega no celular do dono e ele aprova com um toque.
- **Atribuição de pedidos:** link e cupom do WhatsApp rastreados para provar ROI.
- **Onboarding com Places:** digitar o nome do negócio e já puxar nota, avaliações, endereço e concorrentes reais.
- Vera com mais perguntas, mais amostras, vários motores (ChatGPT, Perplexity) e histórico semanal.

## Origem

Começou como um protótipo do ChatGPT Sites (Maya, Theo, Lia, Davi e Nina com Tavily + Gemini). Na branch `feat/boca-a-boca` foi reescrito em Next.js + Convex. As travas anti-alucinação da pesquisa original foram para `convex/theo.ts`.

Material da entrega: [roteiro do vídeo](docs/roteiro-video.md) · [pitch](docs/pitch.md).

Licença: MIT.
