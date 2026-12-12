# Render no servidor (Reel MP4 e slides JPEG)

Este caminho gera o vídeo do Reel e as imagens dos slides sem ninguém abrir o navegador. Ele roda o Remotion dentro de um Vercel Sandbox (`@remotion/vercel` 4.0.547).

- O Convex (`convex/render.ts`) chama a rota `app/api/render`.
- A rota sobe um sandbox a partir de um snapshot, que já tem o Chrome, o Remotion e o bundle das composições.
- O arquivo pronto vai para o Vercel Blob. O Convex copia esse arquivo para o storage dele e grava nos mesmos campos do render no navegador:
  - Reel: `render.url`, via `applyVideoRender`;
  - feed: `slideImages`.

Em produção, se faltar qualquer peça abaixo, `requestRenderForPost` devolve `{ ok: false, fallback: "previa" }` e o fluxo manda o link `/previa`.

## 1. Vercel (projeto do site)

1. **Blob store**: em Storage, crie um store Blob e ligue-o ao projeto. Isso cria a env `BLOB_READ_WRITE_TOKEN`.
2. **Envs do projeto** (Production):
   - `RENDER_SECRET`: um segredo longo e aleatório, igual ao do Convex.
   - Opcional: `REMOTION_LICENSE_KEY`. Sem ela, usa `free-license`, que vale para empresa de até 3 pessoas. Acima disso, é preciso a licença da Remotion.
   - Opcional: `REMOTION_SNAPSHOT_ID`, para fixar um snapshot. Sem ela, a rota lê o id em `render-snapshot/latest.json` no Blob.
3. **Credenciais do Sandbox**: nas funções da Vercel, o token OIDC é automático e não precisa de nada.

## 2. Snapshot (bundle das composições)

Rode o snapshot uma vez, e de novo sempre que mudar `components/studio/reel/*` ou `components/studio/konva/*`:

```bash
vercel env pull .env.local   # traz BLOB_READ_WRITE_TOKEN e VERCEL_OIDC_TOKEN (vale ~12 h)
set -a; . ./.env.local; set +a
npm run render:snapshot      # bundle → sandbox → snapshot (sem expiração) → id gravado no Blob
```

Outra opção é rodar no build da Vercel. Para isso, mude o Build Command para `npm run build && npm run render:snapshot`. O id fica gravado também por deploy (`render-snapshot/<VERCEL_DEPLOYMENT_ID>.json`). Essa opção deixa cada build uns 2 a 4 minutos mais lento.

## 3. Convex (prod)

```bash
npx convex env set RENDER_SECRET <mesmo segredo da Vercel>
# APP_URL já existe: a rota é ${APP_URL}/api/render. Para outro host: RENDER_API_URL=https://.../api/render
```

## Sem conta na Vercel (desenvolvimento)

Com `npm run dev`, a mesma rota funciona sem Blob e sem snapshot: ela roda o Remotion na sua máquina (`lib/render/local.ts` e `scripts/render-local.mjs`). Quem escolhe é `lib/render/choose.ts`:

| Ambiente | Blob e snapshot | Quem gera |
|---|---|---|
| Produção (`next build` e `next start`, ou Vercel) | com ou sem | Sempre o Vercel Sandbox. Se faltar algo, responde 503 |
| Desenvolvimento (`npm run dev`) | com os dois | Vercel Sandbox |
| Desenvolvimento | falta um | A própria máquina |

**Teste direto da rota**, sem Convex. Em um terminal:

```bash
RENDER_SECRET=teste-local npm run dev
```

Em outro:

```bash
curl -H 'Authorization: Bearer teste-local' http://localhost:3000/api/render
# {"ok":true}

curl -H 'Authorization: Bearer teste-local' http://localhost:3000/api/render -d '{
  "kind": "reel",
  "inputProps": {
    "takes": [{ "src": "http://localhost:3000/demo-media/smash-crosta.jpg", "kind": "image", "start": 0, "end": 2, "overlay": "Crosta de verdade" }],
    "hook": "O smash de hoje",
    "cta": "Peça no WhatsApp"
  }
}'
# {"id":"local-...","status":"renderizando"}

curl -H 'Authorization: Bearer teste-local' http://localhost:3000/api/render/local-...
# no fim: {"status":"pronto","progress":1,"url":"http://localhost:3000/api/render/local/reel-....mp4","size":...}
```

**Com o Convex local**, para o Assistente e a aprovação de posts usarem esta rota: grave o mesmo segredo com `npx convex env set RENDER_SECRET teste-local`. O endereço sai de `SITE_URL`, que o passo do login já define. Só o Convex local alcança `localhost`; um deployment na nuvem, não.

Bom saber:

- **Fotos da demo:** com o site em `localhost`, o Convex não monta o endereço das fotos e vídeos prontos da demo (`siteBase`, em `convex/media.ts`). Por esse caminho, use mídia enviada por você na biblioteca. O botão de baixar do site não tem esse limite.
- **Primeira vez:** o Remotion baixa o próprio Chrome para `node_modules/.remotion`. As fontes vêm do Google Fonts, então é preciso internet.
- **Tempo e memória:** cada pedido empacota as composições de novo e usa uma aba do Chrome por vez. Os pedidos entram em fila. Conte de 1 a 4 minutos por Reel curto.
- **Arquivos:** ficam em `.render-local/`, fora do git, e não expiram. A rota que os entrega só existe em desenvolvimento e só aceita nomes no formato que o render gera.

## Limites e cuidados

- **Plano Hobby**:
  - o sandbox dura no máximo 45 min (usamos 15 min);
  - até 10 renders simultâneos;
  - a função tem até 300 s. Os slides rodam síncronos nesse tempo, e o Reel é detached.
- **Custos**: o uso de sandbox é cobrado por tempo de CPU. Configure o Spend Management.
- **Limpeza**: os arquivos em `renders/` no Blob não expiram sozinhos. O Convex já guardou a cópia dele, então dá para apagar periodicamente.
- **Bundle da função**: `@remotion/vercel` importa `@remotion/renderer`. Se o deploy reclamar do tamanho da função, adicione no `next.config.ts`: `serverExternalPackages: ["@remotion/vercel", "@remotion/renderer"]`.
- **WebGL (personagem 3D com `@remotion/three`)**: o sandbox não tem GPU. Passe `chromiumOptions.gl = "swangle"` (WebGL por software, SwiftShader). O tipo aceita e a opção chega ao Chrome do sandbox, mas isso não foi testado lá. Espere um render bem mais lento e valide com um render real antes de depender disso.
