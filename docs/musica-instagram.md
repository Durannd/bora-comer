# Músicas do Instagram nos Reels

A Nina pode colocar nos Reels músicas da biblioteca oficial do Instagram, de preferência as que estão em alta. Ela sugere 3, e você ouve e troca na prévia do post ou pelo chat ("troca a música", "sem música", "põe uma mais animada").

O Instagram só libera essas músicas para contas **ligadas a uma Página do Facebook**, por uma conexão chamada "Login do Facebook". A conexão de hoje (Login do Instagram) continua publicando normalmente. Enquanto a Página não estiver conectada, o Reel sai como sempre, com o som original do vídeo, e o app mostra: "Para usar as músicas do Instagram, conecte sua Página do Facebook."

## O que você precisa fazer (uma vez)

### 1. Criar a Página do Facebook

1. Entre no Facebook com a sua conta pessoal.
2. Menu → **Páginas** → **Criar nova Página**.
3. Nome: o nome do negócio (ex.: Bora Comer). Categoria: Restaurante (ou a do seu negócio).
4. Salve. Não precisa postar nada nela.

### 2. Ligar o @ do Instagram à Página

1. No app do Instagram, abra o perfil do negócio → **Editar perfil** → **Página** (ou "Conectar ou criar").
2. Escolha a Página que você acabou de criar.
3. Confira que a conta do Instagram é **Profissional** (Empresa ou Criador de conteúdo). Se for pessoal, troque em Configurações → Tipo de conta.

### 3. Gerar o token no Graph API Explorer

1. Abra [developers.facebook.com/tools/explorer](https://developers.facebook.com/tools/explorer).
2. Em **App da Meta**, escolha o mesmo app que já usamos para o Instagram.
3. Em **Usuário ou Página**, escolha **Token de usuário**.
4. Em **Permissões**, adicione:
   - `instagram_basic`
   - `instagram_content_publish`
   - `pages_show_list` (só para o script achar o ID da conta)
5. Clique em **Generate Access Token**, entre com o Facebook e marque a Página e o @ quando ele perguntar.
6. Copie o token que aparece. Ele é curto (vale cerca de 1 hora). **Não mande esse token para ninguém.**

### 4. Trocar por um token de longa duração e gravar no app

No computador com o projeto, na pasta dele, rode (troque os valores entre aspas; o ID e o segredo do app estão em developers.facebook.com → seu app → Configurações → Básico):

```bash
FB_APP_ID="id do app" FB_APP_SECRET="segredo do app" FB_SHORT_TOKEN="token copiado" node scripts/ig-fb-token.mjs
```

O script troca o token por um que vale cerca de 60 dias, mostra o nome da Página, o @ ligado e o ID da conta, e testa se as músicas em alta respondem. Ele nunca mostra o token inteiro, só os 4 últimos caracteres.

Se estiver tudo certo, rode de novo com `--set` no final para gravar no Convex:

```bash
FB_APP_ID="..." FB_APP_SECRET="..." FB_SHORT_TOKEN="..." node scripts/ig-fb-token.mjs --set
```

Isso grava `IG_FB_ACCESS_TOKEN` e `IG_FB_USER_ID` (só valem para a demo). Outro negócio cola o token e o ID em **Ajustes → Conectar fontes → Músicas do Instagram**.

**Renovação:** o token vale cerca de 60 dias. Antes de vencer, repita os passos 3 e 4.

## Como a Nina escolhe

- **Clima pelo objetivo e pelo negócio:** oferta e alcance pedem música animada; bastidor e dica, calma; depoimento e prova social, emotiva. Hamburgueria puxa batida; café puxa lo-fi; bar puxa samba.
- **Busca:** primeiro as em alta (o Instagram devolve as em alta quando a busca vai vazia), depois 2 ou 3 buscas pelo gênero e pelo clima.
- **Nota:** em alta ganha ponto; a música precisa durar pelo menos o Reel; clima certo ganha; quando o personagem fala, música sem letra ganha. Se der, o Gemini ouve a prévia das 3 finalistas para saber o andamento (BPM), se tem letra e o clima.
- **Volume:** com o personagem (ou a narração) falando, música em 35 e o vídeo em 100. Sem fala, música em 80 e o som do vídeo em 25. O Instagram usa um volume só para o vídeo inteiro (não abaixa a música só na hora da fala).
- **Ritmo (melhor esforço):** na primeira escolha, antes do vídeo ser gerado, os cortes sem fala são ajustados para terminar numa batida (a cada 2 batidas, ou 4 se a música for rápida). Cortes com fala não mudam. O Instagram começa a música no trecho padrão dele e a API não deixa escolher o ponto de início, então a batida pode não cair exatamente no corte.
- **Trocar a música não pede vídeo novo:** a música não entra no MP4. O Instagram coloca a música na hora de publicar.

## Na publicação

- Reel com música e Página conectada: publica pelo Login do Facebook com a música escolhida.
- Se o Instagram recusar a música, o Reel sai sem ela e você recebe um aviso de uma linha.
- Sem Página conectada ou com "Sem música": publica como sempre, com o som original.
- Música só vai em Reel (a documentação do Instagram não fala de Stories).

## Limites conhecidos

- A prévia da música (para ouvir no app) expira em cerca de 1,5 dia. O app renova sozinho quando você abre o post; se o Instagram não mandar prévia, aparece o link "Ouvir no Instagram".
- Na prévia do app, a música toca junto com o vídeo pronto. Antes do vídeo ser gerado, dá para ouvir a música sozinha.
