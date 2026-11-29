# Melhores horários de postagem por nicho

Os horários estão no fuso de Brasília. A tabela completa (2 a 3 janelas por dia, com o formato e o motivo de cada uma) fica em `convex/lib/postingTimes.ts`.

## Como o horário é escolhido

1. **A conta tem dado próprio:** o snapshot do Instagram tem horas com pelo menos 3 posts (`preferredHours`) e 12 ou mais posts analisados (`OWN_DATA_MIN_POSTS`). Nesse caso valem as horas que mais engajaram na página. O motivo exibido é "público mais ativo na sua página".
2. **Sem dado próprio:** vale a tabela do nicho. O texto livre de `business.niche` é mapeado para uma categoria por palavras-chave; quando nada casa, a categoria é `comercio_local`. O motivo exibido é, por exemplo, "melhor horário para hamburguerias: decisão do jantar".
3. **Regras gerais:** a sugestão fica pelo menos 30 minutos à frente, respeita o prazo da tendência e não fica a menos de 20 horas de outro post na fila (a Nina usa essa folga).

O post sai cerca de 1 a 2 horas antes do pico de decisão de compra do nicho. Exemplo: segundo o iFood, o pedido do jantar se concentra das 18h às 22h, com pico às 20h, então o post de comida vai ao ar às 17h30.

**Onde é usado:**
- Nina (`convex/nina.ts`): no horário do roteiro novo, com uma linha "Horário: … — motivo" no log da execução.
- Copiloto: ferramenta de leitura `melhores_horarios`.

**Pendente:** o reagendamento na aprovação (`approvePost` em `convex/posts.ts`, quando o horário sugerido já passou) ainda usa a regra antiga, `bestSlot` com a regra de comida. Esse trecho foi deixado de fora para não conflitar com a frente que mexe no fluxo de aprovar e agendar.

## Evidência

**Conflito entre as fontes.** As ferramentas globais (Sprout, Hootsuite) apontam o meio do dia em dias úteis como o melhor horário e o fim de semana como o mais fraco. Os dados de público brasileiro apontam outra coisa: segundo a mLabs/Kiso, 27% acessam o Instagram das 20h à 0h; segundo a Opinion Box, cerca de 47% usam das 18h à 0h. Na comida, o consumo também pesa para o outro lado: no iFood, sexta a domingo têm cerca de 37% mais pedidos. Por isso a tabela posta no fim de semana nos nichos de comida e de lazer.

**Legenda da coluna Evidência:**
- `nicho`: existe dado publicado do setor (Food & Beverage, Retail ou Healthcare da Sprout, ou iFood).
- `geral`: só existe dado geral de Instagram, e a janela foi derivada do hábito de compra do nicho.
- "parcial": o dado é de alimentação em geral, não do subnicho.

| Nicho | Evidência | Melhor janela (seg–qui) | Sexta | Sábado | Domingo |
|---|---|---|---|---|---|
| Restaurante | nicho | 10h30 decisão do almoço | 10h30 | 17h30 pico do delivery | 10h30 almoço em família |
| Hamburgueria/lanchonete | nicho | 17h30 decisão do jantar | 17h sextou | 17h30 | 17h30 |
| Pizzaria | nicho | 17h30 | 17h | 17h (sábado tem mais de 21% das pizzas) | 17h |
| Padaria/café | nicho (parcial) | 6h30 a caminho do trabalho | 6h30 | 7h30 | 7h30 |
| Bar | geral | 17h happy hour | 16h30 | 11h30 | 11h feijoada e futebol |
| Doceria/confeitaria | nicho (parcial) | 14h30 vontade de doce | 14h30 | 10h festa de hoje | 10h30 sobremesa do almoço |
| Açaí/sorveteria | nicho (parcial) | 15h30 calor da tarde | 15h30 | 14h30 | 14h30 |
| Mercado/hortifruti | geral (varejo como proxy) | 17h a caminho de casa | 17h | 8h compra grande | 8h |
| Salão/barbearia | geral | 19h30 planejar a semana | 10h vagas do fim de semana | 8h vagas de hoje | 19h30 agendar a semana |
| Estética | geral | 20h | 20h | 10h | 19h30 |
| Academia/estúdio | geral | 17h antes do treino | 17h | 8h | 19h foco na semana |
| Pet shop | geral | 19h30 em casa com o pet | 19h30 | 8h30 banho e tosa | 19h30 |
| Moda | nicho (varejo) | 20h30 rolagem da noite | 18h look do fim de semana | 10h | 20h |
| Ótica | geral | 12h intervalo do almoço | 12h | 9h30 | 19h |
| Farmácia | geral | 19h | 19h | 9h plantão | 9h |
| Oficina mecânica | geral | 7h deixar o carro | 7h | 8h | 18h agendar revisão |
| Papelaria | geral | 19h lição de casa | 19h | 9h | 18h |
| Floricultura | geral (datas: nicho) | 11h presente de última hora | 10h | 8h | 8h |
| Clínica/odonto | nicho (healthcare) | 12h agendar no almoço | 12h | 10h | 19h30 |
| Comércio local (fallback) | geral | 18h saída do trabalho | 18h | 10h | 19h |

**Pontos sem dado:**
- TikTok: os dados da Sprout (setores) e da Metricool (Brasil, 18h–21h) foram levantados, mas a tabela não separa a plataforma. As janelas de Reels servem de base para o TikTok.
- Não foi encontrado dado de horário para academias, pet shops, farmácias, óticas, oficinas, papelarias nem para moda por hora no Brasil.
- Não foi encontrada a janela "almoço 11h–13h / jantar 18h30–21h" atribuída ao iFood ou à Abrasel, por isso ela não é citada.

## Fontes

**Gerais e por setor:**
- Sprout Social, Instagram (2026; Food & Beverage, Retail, Healthcare): https://sproutsocial.com/insights/best-time-to-post-on-instagram/
- Sprout Social, TikTok (2026): https://sproutsocial.com/insights/best-times-to-post-on-tiktok/
- Hootsuite, Instagram (nov/2025; dining/hospitality, retail; lido por trecho da busca): https://blog.hootsuite.com/best-time-to-post-on-instagram/
- Later via Shopify (varejo às 12h e às 19h): https://www.shopify.com/blog/time-post-instagram
- Buffer pt-BR (jan/2026): https://buffer.com/pt/resources/melhor-horario-para-postar-no-instagram
- Metricool pt (jul/2026; Reels 18h–21h, Stories 11h–14h): https://metricool.com/pt/melhor-horario-para-postar-instagram/
- mLabs/Kiso Insights (fev/2026): https://www.mlabs.com.br/blog/melhores-horarios-para-postar-nas-redes-sociais/
- Opinion Box via Stone: https://conteudo.stone.com.br/melhor-horario-para-postar-no-instagram/

**Consumo no Brasil:**
- iFood, hábitos de consumo (2024–2026): https://centraldovarejo.com.br/habitos-de-consumo-no-delivery-mudam-no-brasil-aponta-ifood/
- iFood Goiânia (pico às 20h): https://www.maisgoias.com.br/cidades/sem-louca-suja-saiba-o-horario-em-que-o-goianiense-prefere-pedir-comida-por-aplicativo/
- iFood pizza (2026): https://www.tribunadosertao.com.br/financas/2026/07/10/937347-ifood-entrega-cerca-de-195-pizzas-por-minuto-no-primeiro-semestre-deste-ano
- Abrasel (2025): https://mercadoeconsumo.com.br/23/05/2025/foodservice/dia-dos-namorados-8-em-cada-10-bares-e-restaurantes-esperam-aumento-de-faturamento/amp/
- Agendamento de beleza (set/2026; fonte promocional): https://www.uai.com.br/?p=174745
- Ibraflor (2025): https://www.band.com.br/agro/noticias/vendas-de-flores-no-dia-das-maes-devem-aumentar-10-em-2025-orquideas-e-rosas-sao-destaques-202505021050
- Ibraflor (2026, via CNN Brasil): https://www.cnnbrasil.com.br/agro/vendas-de-flores-devem-crescer-8-no-dia-dos-namorados/
