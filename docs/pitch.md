# Pitch · Boca a Boca (5 slides)

Hack Brasil 2026 · Trilha Logística & automação · Demo: https://boca-a-boca-ten.vercel.app

> **Pilar: Boca a Boca = social media + influencer numa plataforma só.** Social media que escuta, responde, planeja e posta com a mídia real da casa; influencer (em breve, um personagem digital do próprio negócio) que dá cara e voz a isso. Não é ERP de restaurante. GEO/AEO só entra porque a plataforma faz por você: publica a página que o Google e as IAs leem.
>
> Menu enxuto, seis telas: **Hoje · Reputação · Estúdio · Inteligência · Copiloto · Ajustes.**

Frase-guia: **"Conector e orquestrador do trabalho digital: integrações → fila única → aprovação humana → ação."**

Posicionamento: **para pequenos comércios locais** (comida, varejo e serviços). Comida é o primeiro segmento e o exemplo da demo, não o limite: padaria, loja, salão, pet shop e oficina usam os mesmos agentes, ajustados ao nicho.

---

## Slide 1 · O problema
**Título:** Uma pessoa, quatro canais, nenhum tempo

- 59% dos pequenos negócios têm uma pessoa só cuidando de todo o digital (Sebrae, 2026)
- O feedback fica espalhado: Google, iFood, Reclame Aqui, Instagram
- 96% dos clientes leem avaliações no Google, mas restaurantes (nosso primeiro segmento) respondem só 24% delas
- Um social media custa de R$ 800 a R$ 3.000 por mês. A IA barata entrega foto falsa do produto

**Notas do apresentador:** Pensem na dona de uma hamburgueria, ou de um salão de beleza. Ela abre quatro apps por dia, responde avaliação no intervalo do atendimento e posta quando sobra tempo. O que falta não é ferramenta, é alguém para juntar e organizar o trabalho. Hoje esse trabalho simplesmente não acontece, e três em cada quatro avaliações ficam sem resposta.

---

## Slide 2 · A solução e os 4 pilares
**Título:** Integrações → fila única → aprovação humana → ação

1. **Posição no mercado:** feedbacks da marca centralizados + SEO local e visibilidade em IA
2. **Análise das redes:** ingestão do analytics do Instagram e loop de aprendizado
3. **Ações automáticas:** respostas, plano da semana, posts com mídia real, publicação e relatório
4. **Copiloto de social media:** pergunte em português; ele consulta os dados e propõe a ação

**Notas do apresentador:** O Boca a Boca é um orquestrador. Ele conecta as fontes, normaliza tudo numa fila única e entrega para agentes especializados: Lia, Davi, Maya, Nina e Vera. Eles fazem o trabalho repetitivo. O dono só aprova. É logística de informação: o dado entra bagunçado, sai como ação pronta, e nada vai a público sem um humano.

---

## Slide 3 · A demo em 90 segundos
**Título:** Do "batata murcha" ao post aprovado

- Reputação: reclamação do iFood → resposta da Lia → aprovar
- Diagnóstico com evidência clicável → plano da semana (no Hoje) → "Fazer por mim"
- Copiloto: "o que tão reclamando de mim?" → chips de ferramenta → cartão de confirmação
- Estúdio: mídia real + editor de carrossel + princípios de neuromarketing + trava anti-promessa
- Inteligência → Nas IAs: Gemini com busca nomeia as hamburguerias reais de Curitiba que aparecem no lugar → conteúdo-resposta + página pública /n/bora-comer que a IA lê

**Notas do apresentador:** O restaurante é fictício, e as avaliações são de exemplo, com selo na tela. Reparem no copiloto: cada chip é uma consulta real ao banco. Quando peço uma ação, ele só propõe. E no fim, a Vera: o Bora Comer aparece em zero por cento das respostas de IA, o que está correto, e vemos quem aparece no lugar.

---

## Slide 4 · Tecnologia, segurança e honestidade
**Título:** Automação de verdade, sem maquiagem

- Next.js na Vercel + Convex (banco reativo, crons, scheduler, storage) + Gemini (JSON, visão, busca, tool calling)
- Crons, retry com backoff, fallback determinístico, idempotência e orçamento diário
- Segurança: dados externos isolados contra prompt injection, escrita só com confirmação, token de admin, chaves do cliente cifradas (AES-GCM), LGPD com pseudônimo
- **Real hoje:** Gemini, Vera com Google Search, Trends, Open-Meteo, calendário, copiloto, cofre
- **Pronto, falta chave:** Places, Apify, Instagram Graph, Firecrawl, Resend, Shotstack
- **Simulado e rotulado:** avaliações de exemplo, métricas e publicação sem Instagram
- 144 testes automatizados da lógica pura

**Notas do apresentador:** As contas que importam são feitas em código, não pelo modelo. Todo dado externo entra marcado como "não confiável". O copiloto nunca escreve sozinho. E separamos três colunas: o que é real, o que está pronto esperando a chave do dono e o que é simulado. Na tela, o simulado sempre aparece com rótulo.

---

## Slide 5 · Próximos passos e o pedido
**Título:** Do piloto à rede

- Validação com personas: dona de doceria, social media, jurado e sócio de rede
- Roadmap:
  - multi-unidade e modo agência
  - OAuth do Instagram
  - aprovação pelo WhatsApp
  - atribuição de pedidos (link e cupom rastreados)
  - onboarding com Places
- Pedido: comércios piloto em Curitiba (começando por comida) e acesso às APIs oficiais (Google Business Profile, iFood Merchant)

**Notas do apresentador:** Ainda não temos clientes pagantes. O que temos é feedback de personas reais, e ele virou o roadmap. A agência quer várias unidades, o dono quer aprovar pelo WhatsApp e o sócio quer ver pedido atribuído. Pedimos três comércios piloto, começando por comida, e uma ponte com as APIs oficiais. O código dos conectores já está pronto.

---

## Perguntas prováveis da banca

**1. O que é real e o que é simulado?**
São reais o Gemini em todos os agentes, a Vera com Google Search grounding, Google Trends, Open-Meteo, calendário, o tool calling do copiloto e o cofre de chaves. Os conectores de Places, Apify e Instagram estão prontos, mas falta a chave do dono. Avaliações, concorrentes e criadores da demo são de exemplo. Publicação e métricas sem Instagram são simuladas. Tudo isso aparece rotulado na tela.

**2. Como vocês evitam alucinação?**
- Métricas, notas e scores são calculados em código. O modelo só redige.
- O copiloto só responde com o que as ferramentas trouxeram e é instruído a dizer "não há dado" quando faltar.
- A trava anti-promessa barra cupom ou desconto que não esteja na base do dono.
- A Vera só conta a menção de marca se a IA citar um destaque real do negócio (prato, produto ou serviço).

**3. Por que não usar só o ChatGPT?**
Porque o ChatGPT não tem os dados do negócio nem faz o trabalho sozinho. O Boca a Boca conecta as fontes, roda nos crons sem ninguém pedir, guarda o histórico, mede o resultado e executa a ação depois da aprovação. O chat é só uma das portas. O valor está na fila única e na orquestração.

**4. Quanto custa por negócio?**
O custo variável é quase todo chamada de Gemini. Cada ação gasta "unidades" de um orçamento diário configurável (`DAILY_BUDGET_UNITS`, padrão 300): uma mensagem do copiloto custa 1, uma medição da Vera custa 12. Ainda não medimos o custo em reais por negócio em produção. Esse é o próximo número que queremos mostrar, contra os R$ 800 a R$ 3.000 de um social media.

**5. E a LGPD?**
- O autor da avaliação vira pseudônimo, e dados pessoais do texto são removidos na ingestão.
- Guardamos só texto, nota e data, e não republicamos avaliações.
- As chaves do cliente ficam cifradas com AES-256-GCM, e a chave mestra nunca sai do servidor.
- A coleta é feita com a chave e a autorização do próprio dono.

**6. Como escala?**
O Convex já é multi-negócio no modelo de dados. Crons e scheduler rodam por negócio, e o orçamento e as travas são por deployment. O próximo passo é login com várias unidades por conta, para redes e agências. Na integração, o caminho é trocar token colado por OAuth oficial (Instagram, Google Business Profile, iFood Merchant).
