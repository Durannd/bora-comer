# Músicas do Instagram nos Reels

A Nina pode colocar nos Reels músicas da biblioteca oficial do Instagram, de preferência as que estão em alta. Ela sugere 3, e você ouve e troca na prévia do post ou pelo chat ("troca a música", "sem música", "põe uma mais animada").

As músicas usam a mesma conexão do Instagram que publica os posts ("Conectar com Instagram", em Ajustes). Não é preciso ligar uma Página nem colar token. Quem conectou pelo login antigo do Instagram precisa conectar de novo.

A documentação da Meta ainda pede uma Página do Facebook ligada à conta. Em 21/12/2026 a busca respondeu para duas contas reais sem essa etapa. Se alguma conta for recusada, o Reel sai sem música e o dono é avisado.

## Como a Nina escolhe

- **Clima pelo objetivo e pelo negócio:** oferta e alcance pedem música animada; bastidor e dica, calma; depoimento e prova social, emotiva. Hamburgueria puxa batida; café puxa lo-fi; bar puxa samba.
- **Busca:** primeiro as em alta (o Instagram devolve as em alta quando a busca vai vazia), depois 2 ou 3 buscas pelo gênero e pelo clima.
- **Nota:** em alta ganha ponto; a música precisa durar pelo menos o Reel; clima certo ganha; quando o personagem fala, música sem letra ganha. Se der, o Gemini ouve a prévia das 3 finalistas para saber o andamento (BPM), se tem letra e o clima.
- **O que entra sozinho:** só música que o Gemini ouviu e considerou adequada, ou sem letra. Paródia política, palavrão e letra pesada ficam fora da sugestão. O dono ainda pode buscar o que quiser.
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
