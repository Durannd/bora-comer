# Assets do personagem — licenças

| Arquivo | Origem | Autor | Licença |
| --- | --- | --- | --- |
| `vroid-shibu.vrm` | VRoid Studio sample "千駄ヶ谷渋 (AvatarSample_D)", espelho CC0 em https://opengameart.org/content/vroid-studio-cc0-models (orig. https://vroid.pixiv.help) | VRoidプロジェクト (pixiv) | CC0. Metadados VRM embutidos: `commercialUssageName: Allow`, `allowedUserName: Everyone`, licença VRoid Hub com `corporate_commercial_use=allow`, `modification=allow`, `redistribution=allow`, `credit=unnecessary` |
| `vroid-fumiriya.vrm` | VRoid Studio sample "桜田 史利矢", mesmo espelho | VRoidプロジェクト (pixiv) | Igual ao anterior |

Modificação feita aqui (permitida pela licença): texturas embutidas reduzidas para no máximo 1024 px e a
miniatura interna para 256 px (de ~16–19 MB para ~9–10 MB). O JSON do glTF e as extensões `VRM` ficaram
intactos (só `bufferViews`/`buffers` foram reempacotados).

O boneco estilizado e os mascotes (gato, cachorro, urso, passarinho, coxinha) são geometria procedural própria
(components/character/rig.ts) — nenhum asset de terceiros.

Avatar realista (selfie): gerado pelo Avaturn (https://avaturn.me) dentro do iframe deles; o GLB exportado é do
usuário e fica no storage do Convex do negócio. Termos: https://avaturn.me/terms.
