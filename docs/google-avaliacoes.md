# Entrar com o Google (Avaliações)

O dono entra uma vez com a conta do Google que cuida do negócio. O Ravi passa a ler todas as avaliações e a publicar a resposta que ele aprovar.

Só aparece quando as duas coisas são verdade: a flag `avaliacoes` está ligada no negócio **e** o servidor tem `GOOGLE_OAUTH_CLIENT_ID` e `GOOGLE_OAUTH_CLIENT_SECRET`. Faltando uma, a tela é a de sempre. Na demo não aparece.

## No Google Cloud

1. **Pedir o acesso.** Formulário https://support.google.com/business/contact/api_default, opção "Application for Basic API Access", com um e-mail que seja dono ou administrador de um Perfil da Empresa verificado e ativo há mais de 60 dias, com site. Em "Quotas", 0 por minuto quer dizer não liberado; 300, liberado.
2. **Ligar as APIs** (APIs e serviços, Biblioteca): Google My Business API (só aparece depois da liberação), My Business Account Management API e My Business Business Information API.
3. **Tela de consentimento:** tipo externo, escopo `https://www.googleapis.com/auth/business.manage`, política de privacidade e domínio do site. Publicar em produção: em modo de teste o acesso vence em 7 dias.
4. **Credencial:** ID do cliente OAuth, tipo Aplicativo da Web. URL de retorno autorizada: `https://<deployment>.convex.site/oauth/google/callback` (ou o valor de `OAUTH_REDIRECT_BASE` seguido de `/oauth/google/callback`).

## Variáveis no Convex

| Variável | Para quê |
| --- | --- |
| `GOOGLE_OAUTH_CLIENT_ID` | ID do cliente |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Segredo do cliente |
| `INTEGRATIONS_KEY` | Cofre, a mesma do Instagram |
| `SITE_URL` | Para onde a pessoa volta |
| `OAUTH_REDIRECT_BASE` | Opcional; sem ela vale `CONVEX_SITE_URL` |

## Teste depois da liberação

Não existe ambiente de teste do Google: o que for publicado aparece de verdade.

1. Ligar a flag em um negócio nosso, com perfil verificado.
2. Em Avaliações, tocar em "Entrar com o Google", autorizar e conferir nome e endereço.
3. Comparar a quantidade com o Google Maps e ver se as já respondidas estão em "Já respondidas".
4. Responder uma avaliação, tocar duas vezes no botão e conferir no Google que saiu uma resposta só.
5. Responder outra direto no Google, tocar em "Atualizar" e ver que ela sai da fila.
6. Tocar em "Sair do Google" e conferir em https://myaccount.google.com/permissions que o acesso sumiu.
7. Só então ligar "Responder elogios do Google sozinho" e esperar um elogio novo.

## Como funciona

- **API:** Google My Business v4.9. A Reviews API nova só existe em `v1alpha`, e o Google pede para não usar alpha em produção. A escolha mora em `convex/lib/googlePerfil.ts`.
- **Leitura:** completa ao entrar, no botão "Atualizar" e a cada 25 dias. A coleta automática que já existe lê só as que mudaram. Até 2.000 avaliações.
- **Guarda:** a política do Google permite guardar o conteúdo por até 30 dias. O que não for relido nesse prazo sai, e "Sair do Google" apaga na hora.
- **Resposta automática:** só elogio novo, só com a chave geral de elogios e a do Google ligadas. Avaliação ruim sempre espera o OK do dono.
- **Mesma conta em dois negócios:** sair em um cancela o acesso no Google inteiro, e o outro vai pedir para entrar de novo.
