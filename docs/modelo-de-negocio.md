# Modelo de negócio do Boca a Boca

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

Leitura: quase todo pequeno negócio está nas redes e no WhatsApp, metade já usa IA, mas pouco mais de um quarto usa IA no marketing com regularidade; quase todo cliente lê avaliações, e só 1 em 4 recebe resposta. O Boca a Boca entra exatamente nessa lacuna: o marketing e a reputação feitos pela IA, comandados pelo WhatsApp e pelo Telegram, com aprovação do dono.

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

## Planos mensais (SaaS)

| Plano | Para quem | Preço/mês | Inclui |
|---|---|---|---|
| **Essencial** | MEI e negócio de uma pessoa | **R$ 89** | 1 negócio, 2 usuários; até 12 posts/mês (foto e carrossel, 4 Reels); respostas de avaliações ilimitadas com aprovação; Telegram e WhatsApp; Identidade da Casa; página para o Google e as IAs; 20 melhorias de foto/mês |
| **Profissional** | Restaurante, salão, loja com equipe | **R$ 199** | Tudo do Essencial + até 30 posts/mês (12 Reels com o personagem), 5 usuários com papéis, autonomia por tipo de tarefa, concorrentes e tendências dos últimos 30 dias, relatório semanal, 60 melhorias de foto e 20 artes/mês |
| **Rede** | Franquias e redes com várias unidades | **R$ 149 por unidade** (a partir de 3) | Tudo do Profissional por unidade + identidade compartilhada, aprovação central, comparativo entre unidades |

**Extras sob demanda:** pacote de 10 Reels extras (R$ 39); 50 artes ou trocas de fundo por IA (R$ 29); usuário adicional (R$ 15/mês).

**O que define o preço:** quantidade de posts e Reels por mês (custo de geração e render), número de usuários, número de negócios/unidades e o volume de imagens geradas. O custo de IA por post fica em centavos, e os limites protegem a margem nos planos de entrada.

## Licença whitelabel

Para agências de marketing, contadores, franqueadoras e plataformas de delivery/ERP que querem oferecer o produto com a marca deles.

| Item | Valor de referência |
|---|---|
| Licença da plataforma (marca, domínio e cores próprias, painel multi-cliente) | **R$ 1.490/mês** |
| Por negócio ativo na carteira do parceiro | **R$ 39/mês** (até 100), **R$ 29/mês** (101 a 500), sob consulta acima |
| Bot próprio no WhatsApp/Telegram com o número/nome do parceiro | incluso (taxas da Meta à parte) |
| Personagem/influencer exclusivo do parceiro | sob consulta |

O parceiro define o próprio preço ao cliente final; a margem típica fica entre 2x e 4x o custo por negócio.

## Consultoria de setup

| Pacote | Valor | O que entrega |
|---|---|---|
| **Setup guiado** | **R$ 390** (uma vez) | 1 hora remota: onboarding por conversa, conexão de Instagram, WhatsApp e Telegram, primeiras 20 fotos organizadas |
| **Setup completo** | **R$ 1.490** (uma vez) | Identidade da Casa montada com o dono, personagem da marca (mascote ou avatar do dono), cardápio/produtos e ofertas cadastrados, calendário do primeiro mês, treinamento da equipe |
| **Setup whitelabel** | **R$ 4.900** (uma vez) | Marca do parceiro, domínio, bot próprio, importação da carteira de clientes e treinamento da equipe do parceiro |

## Por que fecha

- O plano Profissional custa menos de **1/4 do social media mais barato** e trabalha todo dia, inclusive respondendo avaliações.
- O whitelabel leva o produto aonde o pequeno negócio já está (agência, contador, franqueadora), com custo de aquisição baixo.
- O setup cobre o esforço inicial e aumenta a retenção: negócio com identidade e personagem prontos publica desde a primeira semana.
