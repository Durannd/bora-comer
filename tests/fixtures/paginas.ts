// Páginas simuladas, bem diferentes entre si, para a análise por conteúdo (nada aqui é dado real).
import { aggregateMedia, toMediaStat, type Format } from "../../convex/lib/instagram";

/** Domingo, 20/12/2026, 9h em Brasília. */
const AGORA = Date.parse("2026-12-20T09:00:00-03:00");
const TIPO: Record<Format, string> = { foto: "IMAGE", carrossel: "CAROUSEL_ALBUM", reel: "VIDEO" };

/** [dias atrás, hora, formato, curtidas, comentários, alcance (0 = o Instagram não informou), legenda] */
type Linha = [number, number, Format, number, number, number, string];

function pagina(nome: string, ramo: string, vende: string[], linhas: Linha[]) {
  const posts = linhas.map(([dias, hora, format, curtidas, comentarios, alcance, legenda], i) => ({
    id: `${nome}-${i}`,
    at: AGORA - dias * 86400000 + (hora - 9) * 3600000,
    format,
    curtidas,
    comentarios,
    ...(alcance ? { alcance } : {}),
    legenda,
  }));
  const stats = posts.map((p) =>
    toMediaStat(
      {
        id: p.id,
        caption: p.legenda,
        media_type: TIPO[p.format],
        timestamp: new Date(p.at).toISOString(),
        like_count: p.curtidas,
        comments_count: p.comentarios,
      },
      p.alcance
        ? {
            reach: p.alcance,
            likes: p.curtidas,
            comments: p.comentarios,
            saves: 0,
            shares: 0,
            interactions: p.curtidas + p.comentarios,
            views: 0,
          }
        : null,
    ),
  );
  const { byFormat, byHour, topMedia } = aggregateMedia(stats);
  return {
    nome,
    ramo,
    vende,
    agora: AGORA,
    posts,
    medias: { byFormat, byHour, topMedia: topMedia.map(({ hasInsights: _h, permalink: _p, ...m }) => (void _h, void _p, m)) },
  };
}
export type Pagina = ReturnType<typeof pagina>;

const DOCES: Linha[] = [
  [4, 18, "foto", 88, 9, 900, "Brownie recheado saindo do forno. Peça pelo WhatsApp."],
  [6, 12, "foto", 31, 3, 520, "Bolo de cenoura com cobertura de chocolate."],
  [9, 18, "carrossel", 36, 4, 560, "Brigadeiro gourmet para a sua festa, em caixas de 12."],
  [11, 10, "foto", 79, 8, 870, "Tem brownie de doce de leite hoje."],
  [13, 18, "foto", 34, 2, 500, "Brigadeiro de pistache na vitrine."],
  [16, 12, "carrossel", 40, 5, 610, "Bolo de cenoura inteiro ou em fatias."],
  [18, 18, "foto", 28, 2, 480, "Nossa vitrine de hoje está assim."],
  [20, 15, "carrossel", 95, 12, 980, "Brownie na caixa para dar de presente."],
  [23, 12, "foto", 33, 4, 530, "Brigadeiro tradicional, do jeito da vó."],
  [25, 18, "foto", 37, 3, 540, "Bolo de cenoura para o café da tarde."],
  [28, 10, "carrossel", 30, 2, 510, "Encomendas para o fim de semana abertas."],
  [31, 18, "foto", 84, 7, 890, "Brownie com sorvete, a sobremesa de domingo."],
  [34, 12, "foto", 35, 3, 525, "Brigadeiro de colher no pote."],
  [37, 15, "foto", 39, 4, 570, "Bolo de cenoura vulcão."],
  [40, 18, "carrossel", 73, 9, 820, "Três sabores de brownie para escolher."],
  [44, 12, "foto", 29, 3, 490, "Bastidor da cozinha numa terça."],
  [47, 10, "foto", 32, 2, 505, "Brigadeiro de café, novidade da casa."],
];
const VITRINE = ["brownie recheado", "bolo de cenoura", "brigadeiro", "torta de limão", "pudim de leite"];

export const confeitaria = pagina("Doce da Lia", "confeitaria", VITRINE, DOCES);
export const semAlcance = pagina(
  "Doce da Lia",
  "confeitaria",
  VITRINE,
  DOCES.map((l) => [l[0], l[1], l[2], l[3], l[4], 0, l[6]]),
);

export const petShop = pagina(
  "Pet do Bairro",
  "pet shop",
  ["banho e tosa", "ração premium", "consulta veterinária", "coleira", "hotel para cães"],
  [
    [3, 10, "reel", 44, 16, 1900, "Seu cachorro também foge do banho? Olha a cara do Thor."],
    [5, 15, "foto", 18, 1, 420, "Ração premium com entrega no bairro."],
    [8, 10, "foto", 41, 14, 700, "Quantos anos tem o seu gato? A Mel fez 12 hoje."],
    [10, 15, "foto", 16, 2, 400, "Coleira nova em várias cores."],
    [13, 11, "reel", 22, 2, 1700, "Dia de banho e tosa do Bidu."],
    [15, 16, "foto", 20, 1, 430, "Chegou ração premium para filhotes."],
    [17, 10, "reel", 47, 15, 2100, "Ele dorme na sua cama? Conta pra gente."],
    [20, 15, "foto", 19, 2, 410, "Coleira com plaquinha para gravar o nome."],
    [22, 11, "reel", 24, 3, 1650, "Banho e tosa da Nina, antes e depois."],
    [25, 16, "foto", 17, 1, 390, "Ração premium em saco de 10 quilos."],
    [28, 15, "reel", 39, 13, 2000, "Cachorro ou gato? Vote nos comentários."],
    [31, 11, "foto", 21, 2, 440, "Vacinas em dia deixam o passeio tranquilo."],
    [34, 16, "foto", 43, 12, 690, "O que o seu pet apronta quando você sai?"],
    [38, 11, "reel", 23, 2, 1800, "Banho e tosa do Pingo, que adora o secador."],
  ],
);

export const paginaNova = pagina(
  "Nó de Couro",
  "acessórios de couro",
  ["pulseira de couro", "cinto", "carteira"],
  [
    [5, 12, "foto", 80, 10, 900, "Pulseira de couro trançada à mão."],
    [9, 12, "foto", 12, 1, 200, "Cinto feito sob medida."],
    [14, 19, "reel", 20, 2, 300, "Como nasce uma peça no ateliê."],
  ],
);

/** Todos os posts recebem mais ou menos o mesmo. */
export const igual = pagina(
  "Mesa Posta",
  "loja de utilidades",
  ["vela", "toalha", "jarra"],
  Array.from({ length: 18 }, (_, i): Linha => {
    const item = ["Vela perfumada", "Toalha de linho", "Jarra de vidro"][i % 3];
    return [
      3 + i * 3,
      [10, 15, 19][(i * 2 + Math.floor(i / 3)) % 3],
      i % 2 ? "foto" : "carrossel",
      30 + ((i * 7) % 11),
      3,
      500 + ((i * 37) % 60),
      `${item} na loja.`,
    ];
  }),
);
