# Arquitetura do Ravi

Complemento do [README](../README.md): como as partes se ligam, o que roda sozinho e por que foi feito assim.

## As três partes

| Parte | Onde roda | O que faz |
|---|---|---|
| Site | Next.js na Vercel (`app/`, `components/`) | Telas, página pública, links rastreados e a rota que gera vídeo |
| Backend | Convex (`convex/`) | Banco, arquivos, login, regras, agentes, tarefas agendadas e webhooks |
| Render | Vercel Sandbox, chamado por `/api/render`; em desenvolvimento, a própria máquina | Gera o MP4 do Reel e os JPEG dos slides com o Remotion |

O site não guarda regra de negócio nem chave de cliente. As telas leem e escrevem pelo Convex, e a tela muda sozinha quando o dado muda.

## Camadas do backend

1. **Entrada.** Funções públicas em `convex/*.ts` e webhooks em `convex/http.ts`.
2. **Acesso.** `convex/lib/tenancy.ts` confere login, participação no negócio e papel antes de o código da função rodar. Um id de outro negócio recebe a mesma resposta de um id que não existe.
3. **Regras puras.** `convex/lib/*` não acessa o banco na maior parte dos arquivos: recebe dados e devolve decisões. É onde estão as travas, os cálculos e os formatos de mensagem, e por isso é a parte mais testada.
4. **Agentes.** Ações internas que leem o contexto, chamam o Gemini com saída em JSON e gravam o resultado por funções internas.
5. **Saída.** `convex/posts.ts` (Instagram), `convex/channels/` (Telegram e WhatsApp), `convex/reports.ts` e `convex/alerts.ts` (e-mail).

As tabelas estão em `convex/schema.ts` e `convex/tables/`. Quase todas têm `businessId`, que separa os negócios.

## Arquivos principais

| Assunto | Arquivos |
|---|---|
| Contas, negócios e papéis | `auth.ts`, `tenancy.ts`, `team.ts`, `lib/permissions.ts` |
| Assistente: ferramentas, texto do sistema e confirmação | `copilot.ts`, `lib/copilot.ts`, `lib/autonomy.ts`, `lib/chatGuards.ts` |
| Conversa por Telegram e WhatsApp | `messaging.ts`, `channels/`, `lib/messaging/`, `telegram.ts`, `whatsapp.ts` |
| Posts, agenda e publicação | `posts.ts`, `lib/schedule.ts`, `lib/publishPace.ts`, `lib/instagram.ts` |
| Criação de posts | `nina.ts`, `lib/mediaRotation.ts`, `lib/formatAdvice.ts`, `lib/playbook/` |
| Travas de promessa | `lib/guards.ts`, `lib/promiseGuard.ts`, `lib/promiseJudge.ts` |
| Coleta de avaliações e SEO | `ingest/`, `lib/ingest.ts`, `seo.ts` |
| Chaves dos clientes | `integrations.ts`, `lib/crypto.ts`, `ingest/credentials.ts` |
| Personagem, retrato e voz | `characters.ts`, `portraitsNode.ts`, `tts.ts`, `lib/characterCatalog.ts` |
| Vídeo e imagens no servidor | `render.ts`, `app/api/render/`, `lib/render/` (na raiz), `components/studio/reel/` |

Todos os caminhos sem pasta inicial ficam em `convex/`, salvo indicação.

### Como a rota de render está dividida

A rota `app/api/render` só autoriza, confere o formato e responde. O resto fica em `lib/render/`, na raiz do projeto:

| Arquivo | Responsabilidade |
|---|---|
| `schemas.ts` | Formato do pedido, com Zod |
| `http.ts` | Segredo compartilhado e respostas |
| `rules.ts` | Qualidade do vídeo, nomes dos arquivos e mídias de cada slide, sem acesso à rede |
| `provider.ts` | Contrato de quem executa o render |
| `vercel.ts` | Execução no Vercel Sandbox, com o resultado no Blob |
| `local.ts` e `local-files.ts` | Execução na própria máquina e conferência do nome do arquivo |
| `choose.ts` | Escolha: em produção, sempre Vercel; em desenvolvimento sem Blob e snapshot, local |

O que continua funcionando sem cada chave está em uma [tabela do README](../README.md#o-que-funciona-sem-cada-chave).

## O que roda sozinho

Definido em `convex/crons.ts`. Horários de Brasília.

| Tarefa | Quando | O que faz |
|---|---|---|
| Radar | 1 vez por dia (a pesquisa paga no Google, 1 vez por semana) | Procura assuntos em alta |
| Ciclo semanal | segunda, 8h | Roda todos os agentes e envia o relatório por e-mail |
| Números do Instagram | todo dia, 7h | Atualiza seguidores, alcance e resultado dos posts |
| Coleta de avaliações | a cada 6 h | Só negócios reais com fonte conectada |
| Avisos | a cada 15 min | Resumo diário na hora de cada pessoa e pedidos de OK |
| Horários vencidos | a cada 1 h | Dá novo horário a posts que passaram da hora |
| Pautas vencidas | a cada 1 h | Tira da lista o assunto que passou do prazo |
| Vigia | a cada 10 min | Encerra ou refaz tarefas que travaram |
| Limpeza | todo dia, 4h | Apaga cliques e alertas fechados com mais de 90 dias |

O ciclo completo segue esta ordem: Lia, Theo, Vera, Davi, Radar, Maya e Nina. Se um agente falha, o erro fica no histórico e os outros continuam.

## Decisões importantes

### O Assistente propõe, o dono confirma

O Assistente tem 70 ferramentas: 33 de leitura e 37 que mudam algo. As de leitura rodam na hora, com o papel da pessoa conferido. As que mudam algo viram um cartão, e só `confirmAction` executa. Publicar agora, convidar alguém e ligar o automático pedem um segundo toque.

Rodam sem cartão a edição de um post ainda não publicado (com o antes e o depois na tela), guardar uma preferência e os tipos de ação que o dono colocou no automático em Ajustes.

### Cada mensagem para no degrau mais barato que resolve

A mensagem desce por quatro degraus e para no primeiro que resolve:

1. **Botão.** Aprovar, rejeitar, agendar, confirmar e cancelar rodam direto, sem IA.
2. **Pergunta frequente, só de leitura** (`lib/atalhos.ts`): semana, posts esperando OK, próximos posts, avaliações novas ou sem resposta, o que fazer hoje, melhor horário e ajuda. A resposta é montada com os dados do negócio. Só vale quando a frase inteira está no catálogo, com no máximo uma letra errada.
3. **Ferramentas por assunto** (`lib/ferramentasSobDemanda.ts`): uma regra escolhe um de quatro grupos fixos. Na dúvida, vai a lista completa. Todo grupo leva uma ferramenta que abre a lista completa.
4. **Modelo com a lista completa**, para pedido aberto ou com várias ações.

Um atalho nunca muda dado. Negação, ressalva, data, nome próprio ou duas intenções tiram a mensagem do atalho. O grupo é escolhido só pela mensagem do dono, nunca por texto de avaliação ou página, e não dá permissão: papel, confirmação e negócio são conferidos na execução.

Medido em 12/12 com o `gemini-3.1-flash-lite`, em 80 pedidos, só na primeira volta:

| | Lista completa | Com atalhos e grupos |
|---|---|---|
| Ferramenta certa | 79 de 80 | 78 de 80; 80 de 80 depois de ajustar um grupo nos mesmos pedidos |
| Tokens de entrada | 1.190.258 | 812.520 (32% menos) |
| Desses, fora do cache | 299.890 | 302.053 |
| Custo (entrada e saída) | US$ 0,122 | US$ 0,112 (8% menos) |
| Tempo do meio (mediana) | 1,6 s | 1,4 s |

O ganho em dinheiro é pequeno porque a lista completa já aproveita o cache. Por isso os grupos vêm desligados. Os atalhos vêm ligados: 4 dos 80 pedidos saíram sem nenhuma chamada, e eles respondem mesmo com a IA fora do ar.

A variável `COPILOTO_CASCATA` no Convex escolhe: `atalhos` (padrão), `grupos` (atalhos e grupos) ou `off` (como era antes). Cada mensagem que passa pelos atalhos, pelos grupos ou pelo modelo deixa no log uma linha `copilot.medida`, com degrau, voltas e tokens, sem texto de ninguém.

### A promessa é conferida por código

Desconto, brinde, frete grátis ou prazo só passam se o dono cadastrou a oferta. A primeira etapa é feita por regras. Depois vale o cadastro do dono e, se ainda houver dúvida, um segundo pedido ao Gemini. Sem Gemini, a regra mais rígida decide. A conferência acontece de novo no momento de publicar.

### Nenhum post sai duas vezes

`claimPublish` reserva o post em uma transação. O código do envio é gravado antes do último passo no Instagram. Se a tarefa cair no meio, a próxima tentativa consulta o Instagram antes de publicar. O ritmo é de no máximo 3 posts por dia, com 3 horas entre eles; "Publicar agora" ignora o ritmo, com aviso.

### Produto sempre real

A IA não cria foto de produto, prato ou serviço. Ela pode melhorar luz, nitidez e fundo de uma foto real, ou criar uma arte de fundo sem o produto (`imageAi.ts`).

### Presença nas IAs sem chute

A Vera faz a mesma pergunta mais de uma vez ao Gemini com busca do Google e calcula em quantas respostas o negócio aparece, com margem de erro (`lib/visibility.ts`). Se a busca não responder, a tela avisa que mediu só a memória do modelo. A plataforma também publica a página `/n/<slug>`, com dados estruturados e `llms.txt`. A página da demo pede para não ser indexada.

### Nota de um assunto em alta

`segurança × (0,30 × crescimento + 0,30 × relevância + 0,25 × fotos que combinam + 0,15 × prazo)`. Abaixo de 0,7 em segurança, a nota é zero. Está em `lib/trendScore.ts`.

## Conectores

| Fonte | Para quê | Chave |
|---|---|---|
| Google Places | Nota e avaliações | Do dono ou do servidor |
| Apify | Google Maps, Reclame Aqui e iFood | Do dono ou do servidor |
| Firecrawl | Concorrentes, criadores e eventos | Do servidor |
| Instagram Graph API | Publicar, ler números e comentários | Do dono; a do servidor vale só para a demo |
| PageSpeed | Velocidade e SEO da página | Do servidor |
| YouTube | Vídeos em alta | Do servidor |
| Google Trends e Open-Meteo | Buscas em alta e clima | Não precisa |

A chave do dono é colada em **Ajustes → Meu negócio → Integrações**, guardada cifrada, e tem prioridade.

O Firecrawl nunca abre Google, iFood, Instagram, Facebook, TikTok, X, TripAdvisor nem Reclame Aqui (lista em `lib/text.ts`). A coleta pela Apify é um caminho separado, que o dono liga com a própria conta, e o resultado aparece na tela como "coleta automática". Quem conecta responde pelos termos de cada plataforma.

Para atualizar a demo com dados reais: `npx convex run --prod seed:refreshDemoRealOps`.

## Limites conhecidos

- A resposta aprovada não é enviada ao Google nem ao iFood. O dono copia e cola. Falta a integração oficial com as duas plataformas.
- As contas são ligadas com chave colada, não com login de um clique.
- `convex/copilot.ts` tem perto de 5 mil linhas e concentra as ferramentas do Assistente. As regras já foram separadas em `lib/`; dividir o arquivo por assunto é o próximo passo.
- Ordens de serviço existem no backend e na ficha de impressão, mas hoje nenhuma tela cria uma ordem nova.
- O bundle do render é um snapshot. Depois de mudar a composição do Reel, é preciso rodar `npm run render:snapshot`.

## Cota do Gemini

- `GEMINI_VERTEX_KEY` (opcional): as chamadas vão pela Vertex AI, cobradas no projeto do Google Cloud. Sem ela, vale a Gemini API com `GEMINI_API_KEY`.
- Cota cheia (429) ou sobrecarga (503) no modelo principal: a mesma chamada vai uma vez ao `GEMINI_FALLBACK_MODEL` (padrão `gemini-3.5-flash-lite`; `off` desliga).
- Se a IA cair depois de montar um pedido, o dono vê o cartão de confirmação, e não um erro.
