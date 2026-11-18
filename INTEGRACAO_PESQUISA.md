# Pesquisa de restaurantes — Bora Comer

## Como ativar

1. Abra https://app.tavily.com e crie uma conta no plano Researcher gratuito.
2. Gere uma chave da Tavily e cadastre-a **somente no servidor** como segredo `TAVILY_API_KEY`.
3. Mantenha a chave Gemini cadastrada como `GEMINI_API_KEY`. O modelo usado é `gemini-3.1-flash-lite`, sem a ferramenta paga de pesquisa do Google.
4. Reimplante o Site para carregar o segredo e confira a indicação **Conectada**.
5. Faça uma pesquisa com Theo e revise o relatório e os links originais antes de divulgar informações.

Não coloque chaves no código, em screenshots, no navegador ou em repositórios.

## Como funciona

- Uma chamada à pesquisa Tavily Basic retorna links públicos, títulos e trechos. O custo previsto é de 1 crédito Tavily por investigação.
- Uma chamada ao Gemini 3.1 Flash-Lite estrutura as fontes em português e gera o relatório. Não há pesquisa do Google embutida nessa chamada.
- A Tavily dispõe de 1.000 créditos mensais no plano gratuito Researcher; o Gemini possui limites independentes na modalidade gratuita.
- O limite interno da Bora Comer é de 10 tentativas mensais por combinação Tavily + Gemini. Tentativas anteriores permanecem no histórico, mas não diminuem esse contador.
- As fontes precisam de verificação humana. Não há autorização para republicar avaliações do Google Maps, vídeos, imagens ou cardápios integrais.
- Maya gerencia as etapas; Theo utiliza as APIs de pesquisa e organização de dados.
- O TikTok segue sem integração de publicação e requer aprovação humana.
