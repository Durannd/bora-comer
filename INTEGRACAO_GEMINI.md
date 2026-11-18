# Integração Gemini — Bora Comer

## Como ativar

1. Abra https://aistudio.google.com/apikey e entre com sua conta Google.
2. Aceite os termos e crie uma chave da API Gemini, em um projeto elegível ao plano gratuito.
3. Cadastre a chave **somente no ambiente de produção do Site**, como segredo com nome `GEMINI_API_KEY`.
4. Reimplante o Site para aplicar o segredo e confirme que a conexão aparece como **Conectada**.
5. Execute uma pesquisa com Theo e confira as fontes e as sugestões de busca do Google antes de aproveitar o conteúdo.

Não coloque a chave no código, no navegador, em screenshots ou em um repositório.

## Funcionamento

- O Gemini 2.5 Flash utiliza a ferramenta Google Search para consultar fontes públicas e obter metadados de fundamentação.
- A segunda chamada ao Gemini estrutura a pesquisa em JSON. São duas chamadas de modelo por pesquisa concluída.
- As fontes e as sugestões de busca retornadas pelo Google são registradas no dossiê.
- O limite interno da Bora Comer é de 10 tentativas de pesquisa Gemini por mês; tentativas anteriores com a OpenAI permanecem no histórico e não entram nesse contador.
- A pesquisa não pode copiar nem republicar avaliações do Google Maps, vídeos, imagens ou cardápios protegidos por direitos autorais.
- Maya coordena as etapas do fluxo; a IA do Gemini é usada na investigação de Theo.
- O TikTok continua sem integração de publicação. Todo roteiro e conteúdo continuam sujeitos à revisão humana.

O plano gratuito depende da elegibilidade da conta e das cotas do Google. O uso gratuito também pode ter condições de tratamento de dados diferentes das opções pagas. Confira as condições antes de enviar informações privadas.
