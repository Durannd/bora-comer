# Modelo de negócio do Ravi

> Proposta para depois do hackathon. Valores de referência, a validar com clientes piloto.

## O problema em números

**Tamanho do mercado**
- **Quase 24 milhões** de pequenos negócios ativos no Brasil no 4º trimestre de 2025, alta de 9,7% em um ano (Sebrae, com dados da Receita Federal) [1].
- **3,93 milhões** de pequenos negócios abertos de janeiro a agosto de 2026, alta de 14,3% sobre 2025; 77% são MEI [2].

**Presença digital**
- **82%** usam o WhatsApp como principal canal de comunicação e venda; **73%** vendem por ferramentas on-line (Sebrae, Pulso dos Pequenos Negócios, 12ª edição, 2026) [3].
- **7 em cada 10** têm perfil nas redes sociais; o Instagram é a plataforma preferida (Sebrae) [4].
- **48%** já pagaram propaganda na internet (Sebrae, Pulso, 9ª edição) [5].

**Uso de IA**
- **52%** dos donos de pequenos negócios usaram IA nas duas semanas anteriores à entrevista (Sebrae e Meta Instituto de Pesquisa, Transformação Digital nos Pequenos Negócios, ago/2026, 7.182 entrevistados); nos EUA, medição equivalente deu 21% [6][7].
- **51%** já usam IA e outros **29%** pretendem usar em breve; entre os que usam, **74%** criam imagens e vídeos e **65%** escrevem textos com IA (Sebrae, Pulso, 13ª edição, nov/2026) [8][9].
- **Só 29% usam IA de forma regular em marketing e comunicação**; outros 22% só experimentaram (Sebrae, Pulso, 13ª edição) [9].
- Em 2025, **96%** das MPEs conheciam ferramentas de IA, mas só **46%** as usavam (Sebrae e FGV IBRE) [8].

**Reputação e avaliações**
- **96% dos consumidores leem avaliações on-line antes de escolher** um estabelecimento (pesquisa Decisão Local 2025, citada no panorama Harmo/Abrasel; o mesmo documento cita 86% em outro trecho) [10].
- **Restaurantes respondem só 24% das avaliações** recebidas no Google (Harmo, State of Reputation 2024, com a Abrasel; só 3 redes passaram de 80% de resposta) [10][11][12].
- **63%** dos consumidores preferem escolher estabelecimentos pelas avaliações de outros clientes (Reclame AQUI e Abrasel) [10].

**Tempo e custo**
- Em **59% dos pequenos negócios, uma única pessoa cuida de todo o digital** (Sebrae; número do material original do projeto, a reconferir).
- Um social media custa de **R$ 800 a R$ 3.000 por mês** (faixa de mercado usada no projeto).

Leitura: quase todo pequeno negócio está nas redes e no WhatsApp, metade já usa IA, mas pouco mais de um quarto usa IA no marketing com regularidade; quase todo cliente lê avaliações, e só 1 em 4 recebe resposta. O Ravi entra exatamente nessa lacuna: o marketing e a reputação feitos pela IA, comandados pelo WhatsApp e pelo Telegram, com aprovação do dono.

> Os números vieram de notícias que repercutem as pesquisas; conferir os relatórios originais (DataSebrae, Harmo/Abrasel) antes de uso externo. O 51% e o 52% são de levantamentos diferentes.

**Fontes**
1. [Brasil tem recorde de CNPJ ativos de pequenos negócios (Agência Sebrae)](https://agenciasebrae.com.br/dados/brasil-tem-recorde-de-cnpj-ativos-de-pequenos-negocios/)
2. [Quase 4 milhões de pequenos negócios já foram abertos em 2026 (Agência Sebrae)](https://agenciasebrae.com.br/dados/quase-4-milhoes-de-pequenos-negocios-ja-foram-abertos-em-2026/)
3. [WhatsApp se consolida nas vendas on-line (Agência Sebrae)](https://agenciasebrae.com.br/dados/whatsapp-se-consolida-nas-vendas-on-line-enquanto-facebook-e-lojas-proprias-perdem-folego/)
4. [Sete em cada 10 pequenos negócios têm perfis nas redes sociais (Agência Sebrae)](https://agenciasebrae.com.br/dados/sete-em-cada-10-pequenos-negocios-tem-perfis-nas-redes-sociais-instagram-e-a-plataforma-preferida)
5. [Quase metade dos pequenos negócios investe em propaganda paga na internet (Agência Sebrae)](https://agenciasebrae.com.br/dados/quase-metade-dos-pequenos-negocios-investe-em-propaganda-paga-na-internet)
6. [Sebrae aponta que 52% de pequenos negócios usam IA (Brasil em Folhas)](https://www.brasilemfolhas.com.br/2026/09/sebrae-aponta-que-52-de-pequenos-negocios-usam-ia/)
7. [IA já é usada por 52% dos pequenos negócios brasileiros, mais que o dobro dos EUA (Redepress)](https://redepress.com.br/noticias/2026/11/ia-ja-e-usada-por-52-dos-pequenos-negocios-brasileiros-mais-que-o-dobro-do-indice-registrado-nos-eua/)
8. [IA já está na rotina de 51% dos pequenos negócios (Omie)](https://www.omie.com.br/blog/inteligencia-artificial-pequenos-negocios-sebrae/)
9. [80% dos pequenos negócios já usam ou planejam usar IA, aponta Sebrae (Mix Vale)](https://www.mixvale.com.br/2026/11/10/80-dos-pequenos-negocios-ja-usam-ou-planejam-usar-ia-aponta-sebrae/)
10. [State of Reputation: panorama de reviews no setor de bares e restaurantes 2024 (Harmo/Abrasel, PDF)](https://harmo.me/wp-content/uploads/2025/06/MKT-SOR_Abrasel_2024_Panorama-de-reviews-no-setor-de-bares-e-restaurantes.pdf)
11. [Restaurantes respondem apenas 24% das avaliações feitas pelos clientes (Mercado&Consumo)](https://mercadoeconsumo.com.br/05/07/2024/noticias/restaurantes-respondem-apenas-24-das-avaliacoes-feitas-pelos-clientes/)
12. [Apenas 24% das avaliações feitas pelos clientes são respondidas pelos restaurantes (ANR)](https://anrbrasil.org.br/apenas-24-das-avaliacoes-feitas-pelos-clientes-sao-respondidas-pelos-restaurantes/)

## Como o produto gera impacto

**Reputação vira faturamento**
- Em restaurantes independentes, **cada estrela a mais na nota leva a +5% a 9% de faturamento** (Michael Luca, Harvard Business School, "Reviews, Reputation, and Revenue: The Case of Yelp.com", com dados de receita do estado de Washington) [13].
- Responder avaliações melhora a nota: no estudo de Proserpio e Zervas (Harvard Business Review, 2018, hotéis), quem passou a responder recebeu **cerca de 12% mais avaliações e +0,12 estrela** na média (a conferir no original) [14].
- Hoje restaurantes respondem **só 24%** das avaliações [11]. O Ravi deixa a resposta pronta para **100%** delas, no tom da casa e sem promessa inventada; o dono só aprova.

**Engajamento: o formato certo para cada objetivo**
- Em 52 milhões de posts analisados pela Buffer (2026), **carrosséis têm 6,90% de engajamento por alcance contra 3,31% dos Reels**, e **Reels alcançam 2,25x mais gente que foto única** (30,81% de alcance) [15][16].
- O Ravi escolhe o formato pelos dados da própria conta (alcance por formato, melhores horários) e explica o porquê em cada post; e mantém a constância (posts toda semana, no máximo 3 por dia, com no mínimo 3 h entre eles).

**Custo: o que o dono deixaria de pagar**
- Gestão de redes terceirizada vai de **R$ 500 a R$ 1.000 por mês** no pacote básico e passa de **R$ 5.000 por mês** no completo, com vídeo, estratégia e relatórios [20]. Um microinfluenciador (5 mil a 20 mil seguidores) cobra a partir de **R$ 300 por Reel** [21].
- O Ravi faz as duas funções por **R$ 89 a R$ 199 por mês**, com a aprovação do dono no lugar do trabalho de uma equipe.
- Tempo: na gravação da demo, do pedido no Telegram ao post publicado no Instagram foram **cerca de 3 minutos**, sem o dono abrir o aplicativo.

**Engajamento vira lucro, e a falta dele custa cliente**
- Pela Gallup, clientes totalmente engajados geram **23% a mais** em participação na carteira, lucratividade e receita que o cliente médio. Em restaurantes casuais, eles fazem **56% mais visitas por mês** que os desengajados (28% a mais em fast food) [22][23].
- Pelo Sprout Social Index 2025, **73% dos usuários de redes** dizem que compram do concorrente se a marca não responde nas redes [24].

**Perda invisível: o que o dono perde sem perceber** (estimativa nossa, hamburgueria de R$ 50 mil/mês, ticket de R$ 45)
- **Avaliação e comentário sem resposta.** 73% compram do concorrente quando a marca não responde [24]. Com 30 avaliações e perguntas por mês e 76% sem resposta, são cerca de 17 clientes perdidos: **~R$ 750/mês**.
- **Nota mais baixa por não responder.** São 0,12 estrela × 5% a 9% por estrela: **R$ 300 a 540/mês** [13][14].

**Vendas em risco no mesmo negócio:** R$ 750 de quem pergunta e fica sem resposta, mais R$ 300 a 540 da nota mais baixa. São **R$ 1.050 a 1.290 por mês**, mais de 5 vezes o plano Profissional. É estimativa nossa, e o piloto vai medir o valor real.

**Conversão: do post ao pedido no WhatsApp**
- **82%** dos pequenos negócios vendem pelo WhatsApp [3]. Todo post do Ravi chama para o WhatsApp com link rastreado (/r/), que conta cliques reais por post, sem robôs.
- Casos publicados pela própria Meta (autodeclarados): a Braip reduziu **44% o custo por lead** com anúncios de clique para o WhatsApp, e a Maribel Clean, pequena empresa de Brasília, relatou **vendas diárias 5x maiores** combinando clique para WhatsApp com um agente de IA [17][18].

**Tempo**
- No teste real da demo, um post saiu **do pedido no Telegram ao Instagram em cerca de 3 minutos**, sem abrir o aplicativo.
- A plataforma mede o trabalho poupado por tarefa (respostas, plano, posts, relatório): na demo, **cerca de 27 horas** acumuladas.
- No Sebrae Minas (mar/2026), **38,3%** dos que usam IA relataram mais eficiência e **14,2%** redução de custos [19].

**Dinheiro**
- O plano Profissional (R$ 199/mês) custa de **75% a 93% menos** que um social media (R$ 800 a R$ 3.000/mês), e trabalha todo dia.
- Projeção ilustrativa (estimativa nossa, não medida): um restaurante independente que fatura R$ 50 mil/mês e sobe meia estrela por responder todas as avaliações pode ganhar **de R$ 1.250 a R$ 2.250 por mês** (metade do efeito de +5% a 9% por estrela), de 6 a 11 vezes o preço do plano.

Fontes adicionais:
13. [HBS study finds positive Yelp reviews lead to increased business (Harvard Magazine)](https://www.harvardmagazine.com/2011/10/hbs-study-finds-positive-yelp-reviews-lead-to-increased-business)
14. Proserpio, D.; Zervas, G. "Study: Replying to Customer Reviews Results in Better Ratings". Harvard Business Review, 2018 (conferir o link original).
15. [Instagram Reels vs Feed Posts: which gets more engagement (Smash Balloon, citando Buffer 2026)](https://smashballoon.com/instagram-reels-vs-feed-posts-which-gets-more-engagement/)
16. [2026 Instagram Organic Benchmarks (Socialinsider)](https://socialinsider.io/blog/instagram-carousel-research)
17. [Caso Braip (WhatsApp Business)](https://whatsappbusiness.com/pt-br/resources/success-stories/braip/)
18. [Caso Maribel Clean (WhatsApp Business)](https://whatsappbusiness.com/resources/success-stories/maribel-clean/)
19. [Inteligência artificial cresce nos pequenos negócios em Minas Gerais (Itatiaia, pesquisa Sebrae Minas)](https://www.itatiaia.com.br/suldeminas/inteligencia-artificial-cresce-nos-pequenos-negocios-em-minas-gerais/)
20. [Quanto custa um serviço de gerenciamento de mídia social? (Cronoshare)](https://www.cronoshare.com.br/quanto-custa/servico-gerenciamento-midia-social)
21. [Quanto cobrar por publipost no TikTok (Inteligência Setorial)](https://inteligenciasetorial.com.br/marketing/quanto-cobrar-por-publipost-no-tiktok/)
22. [Why Customer Engagement Matters So Much Now (Gallup)](https://news.gallup.com/businessjournal/172637/why-customer-engagement-matters.aspx)
23. [Customers Coming Back (Gallup)](https://www.gallup.com/workplace/241766/customers-coming-back.aspx)
24. [Social media customer service statistics (Sprout Social)](https://sproutsocial.com/insights/social-media-customer-service-statistics/)
25. [Instagram é decisivo para clientes escolherem restaurantes (CNN Brasil, pesquisa Brazil Panels 2025)](https://www.cnnbrasil.com.br/viagemegastronomia/gastronomia/instagram-e-decisivo-para-clientes-escolherem-restaurantes-diz-pesquisa/)
26. [Média de avaliações de restaurantes no Google (Meio & Mensagem, estudo Abrasel/Harmo/Reclame Aqui 2025)](https://www.meioemensagem.com.br/marketing/media-avaliacoes-restaurantes-google)
27. [Dicas para melhorar o ranking local no Google (Ajuda do Perfil da Empresa no Google)](https://support.google.com/business/answer/10515606)
28. [How Much Time, Money Do Small Businesses Spend on Social Media? (VerticalResponse, 2012)](https://verticalresponse.com/?p=7979)

## Planos mensais (SaaS)

| Plano | Para quem | Preço/mês | Inclui |
|---|---|---|---|
| **Essencial** | MEI e negócio de uma pessoa | **R$ 89** | 1 negócio, 2 usuários; até 12 posts/mês (foto e carrossel, 4 Reels); respostas de avaliações ilimitadas com aprovação; Telegram e WhatsApp; Identidade da Casa; página para o Google e as IAs; 20 melhorias de foto/mês |
| **Profissional** | Restaurante, salão, loja com equipe | **R$ 199** | Tudo do Essencial + até 30 posts/mês (12 Reels com o personagem), 5 usuários com papéis, autonomia por tipo de tarefa, concorrentes e tendências dos últimos 30 dias, relatório semanal, 60 melhorias de foto e 20 artes/mês |
| **Rede** | Franquias e redes com várias unidades | **R$ 149 por unidade** (a partir de 3) | Tudo do Profissional por unidade + todas as lojas no mesmo login (identidade compartilhada e comparativo entre unidades ainda a construir) |

**Extras sob demanda:** pacote de 10 Reels extras (R$ 39); 50 artes ou trocas de fundo por IA (R$ 29); usuário adicional (R$ 15/mês).

**O que define o preço:** quantidade de posts e Reels por mês (custo de geração e render), número de usuários, número de negócios/unidades e o volume de imagens geradas. O custo de IA por post fica em centavos; a conta completa está em [Custo e margem por cliente](#custo-e-margem-por-cliente).

## Licença whitelabel

Para agências de marketing, contadores, franqueadoras e plataformas de delivery/ERP que querem oferecer o produto com a marca deles.

| Item | Valor de referência |
|---|---|
| Licença da plataforma (marca, domínio e cores próprias, painel multi-cliente) | **R$ 1.490/mês** |
| Por negócio ativo na carteira do parceiro | **R$ 39/mês** (até 100), **R$ 29/mês** (101 a 500), sob consulta acima |
| Bot próprio no WhatsApp/Telegram com o número/nome do parceiro | incluso (taxas da Meta à parte) |
| Personagem/influencer exclusivo do parceiro | sob consulta |

A licença só compensa com carteira: com 30 clientes o custo por negócio empata com o plano Essencial (R$ 89) e com 50 cai para R$ 69. Até 30 clientes, a proposta é indicação com comissão de 20%. A marca do parceiro no produto ainda não está implementada.

## Consultoria de setup

| Pacote | Valor | O que entrega |
|---|---|---|
| **Setup guiado** | **R$ 390** (uma vez) | 1 hora remota: onboarding por conversa, conexão de Instagram, WhatsApp e Telegram, primeiras 20 fotos organizadas |
| **Setup completo** | **R$ 1.490** (uma vez) | Identidade da Casa montada com o dono, personagem da marca (mascote ou avatar do dono), cardápio/produtos e ofertas cadastrados, calendário do primeiro mês, treinamento da equipe |
| **Setup whitelabel** | **R$ 4.900** (uma vez) | Marca do parceiro, domínio, bot próprio, importação da carteira de clientes e treinamento da equipe do parceiro |

## Custo e margem por cliente

Estimativa de 12/12/2026, com preços oficiais e dólar a R$ 5,74 mais IOF. O volume de uso é hipótese: ainda não há cliente pagante.

| Uso típico, por mês | Essencial R$ 89 | Profissional R$ 199 | Rede R$ 149 |
|---|---|---|---|
| Custo para atender (IA, pesquisa, vídeo, mensagens, banco) | R$ 40 | R$ 59 | R$ 59 |
| Taxa de pagamento | R$ 5 | R$ 10 | R$ 8 |
| **Margem bruta, antes de imposto, suporte e salários** | **R$ 45 (50%)** | **R$ 130 (65%)** | **R$ 83 (55%)** |
| Margem se o preço da IA dobrar | R$ 21 (23%) | R$ 96 (48%) | R$ 48 (32%) |
| Gasto máximo para conquistar um cliente, com retorno em 3 meses e 6% de imposto | R$ 118 | R$ 355 | R$ 221 |

- O maior custo é a pesquisa na web (busca do Google e Firecrawl), e não a criação. Por isso o Radar roda 1 vez por dia, com a pesquisa paga 1 vez por semana.
- No uso máximo a margem some. Hoje o produto tem teto diário por negócio; o limite mensal por plano será definido com o uso medido no piloto.

## Concorrência e o que fica com a gente

- **Meta:** o Muse para PMEs, anunciado em [10/12/2026](https://about.fb.com/br/news/2026/12/coloque-o-trabalho-em-dia-e-faca-seu-negocio-crescer-com-o-muse-para-pmes/), planeja posts e prepara respostas a comentários dentro da Meta. O Ravi junta a isso as avaliações de Google e iFood, o Reel pronto com o personagem da casa e o comando por conversa.
- **Código aberto, memória fechada:** o que é difícil de copiar é o que cada negócio acumula: identidade, memória do dono, fotos analisadas, histórico de aprovações e o que funciona naquela conta. Sem clientes, essa vantagem ainda está por formar.
- **Dependência da Meta:** Telegram e site fazem o mesmo que o WhatsApp, e todo post pode ser baixado para publicar à mão.

## Por que fecha

- O plano Profissional custa menos de **1/4 do social media mais barato** e trabalha todo dia, inclusive respondendo avaliações.
- O whitelabel leva o produto aonde o pequeno negócio já está (agência, contador, franqueadora), sem precisar vender um a um.
- O setup cobre o esforço inicial e aumenta a retenção: negócio com identidade e personagem prontos publica desde a primeira semana.
