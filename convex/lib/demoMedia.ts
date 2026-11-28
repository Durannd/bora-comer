// Banco de imagens da demo (lógica pura, sem banco): fotos e vídeos REAIS de bancos abertos (Wikimedia
// Commons / Unsplash), servidos de public/demo-media. Não são do "Bora Comer" (que é fictício): são
// exemplos rotulados, para a biblioteca da demo não abrir vazia. Créditos em public/demo-media/CREDITS.md.
// Regra do produto: nada de imagem gerada por IA — só fotografia/vídeo real.

/** Prefixo que marca a mídia de banco de imagens (a UI e os agentes leem a descrição). */
export const STOCK_PREFIX = "Banco de imagens (exemplo)";

/** Só arquivos desta pasta podem ser buscados pelo `media.analyze` (nada de URL arbitrária). */
export const DEMO_MEDIA_DIR = "/demo-media/";
const DEMO_PATH_RE = /^\/demo-media\/[a-z0-9-]+\.(jpg|mp4)$/;

export function isDemoMediaPath(publicPath: string | undefined): publicPath is string {
  return typeof publicPath === "string" && DEMO_PATH_RE.test(publicPath);
}

/** Descrição com o rótulo de banco de imagens (idempotente). */
export function stockDescription(text: string): string {
  return text.startsWith(STOCK_PREFIX) ? text : `${STOCK_PREFIX}: ${text}`;
}

export type DemoMediaItem = {
  file: string;
  kind: "image" | "video";
  contentType: "image/jpeg" | "video/mp4";
  durationSec?: number;
  /** Catálogo curado: usado quando o Gemini não está disponível ou o arquivo não pode ser baixado. */
  description: string;
  tags: string[];
  dishes: string[];
  quality: number;
};

const photo = (file: string, description: string, tags: string[], dishes: string[], quality = 7): DemoMediaItem => ({
  file,
  kind: "image",
  contentType: "image/jpeg",
  description,
  tags,
  dishes,
  quality,
});

export const DEMO_MEDIA: DemoMediaItem[] = [
  photo(
    "smash-burger.jpg",
    "Smash burger com queijo derretendo, tomate e rúcula, embrulhado em papel.",
    ["smash", "close", "queijo derretendo", "burger"],
    ["smash burger"],
    8,
  ),
  photo(
    "burger-duplo.jpg",
    "Hambúrguer duplo com queijo escorrendo, servido no prato.",
    ["duplo", "queijo derretendo", "close", "burger"],
    ["burger duplo"],
    7,
  ),
  photo(
    "burger-costela.jpg",
    "Burger de carne desfiada (estilo costela) no pão brioche com folhas verdes.",
    ["costela", "carne desfiada", "brioche", "close"],
    ["burger de costela"],
    7,
  ),
  photo(
    "smash-crosta.jpg",
    "Hambúrguer smash visto de cima, com a crosta dourada da chapa.",
    ["smash", "crosta", "chapa", "visto de cima"],
    ["smash burger"],
    6,
  ),
  photo(
    "combo-burger-batata.jpg",
    "Hambúrguer com gergelim preto e porção de batata frita.",
    ["combo", "batata frita", "burger", "prato"],
    ["burger", "batata frita"],
    7,
  ),
  photo(
    "batata-rustica.jpg",
    "Batata rústica em gomos com maionese e ketchup.",
    ["batata rústica", "molho", "acompanhamento"],
    ["batata rústica"],
    7,
  ),
  photo(
    "milkshake.jpg",
    "Milkshake de chocolate na taça, com farofa crocante por cima.",
    ["milkshake", "sobremesa", "taça", "doce"],
    ["milkshake"],
    7,
  ),
  photo(
    "burgers-na-grelha.jpg",
    "Hambúrgueres assando na grelha sobre a brasa.",
    ["grelha", "brasa", "carne", "bastidor"],
    ["hambúrguer"],
    7,
  ),
  photo(
    "cozinha-bastidor.jpg",
    "Cozinha profissional com chama alta na frigideira (flambado).",
    ["cozinha", "bastidor", "fogo", "equipe"],
    [],
    6,
  ),
  photo(
    "salao.jpg",
    "Salão pequeno e vazio, mesas de madeira e luminárias pendentes.",
    ["salão", "ambiente", "mesas", "luz quente"],
    [],
    6,
  ),
  photo(
    "delivery-sacola.jpg",
    "Sacola de papel do delivery sendo entregue pela janela do carro.",
    ["delivery", "sacola", "entrega", "embalagem"],
    [],
    6,
  ),
  photo(
    "amigos-comendo.jpg",
    "Amigos dividindo burgers e batatas numa mesa, vista de cima.",
    ["amigos", "mesa cheia", "visto de cima", "burger"],
    ["burger", "batata frita"],
    8,
  ),
  {
    file: "burger-batata.mp4",
    kind: "video",
    contentType: "video/mp4",
    durationSec: 10,
    description: "Vídeo: câmera passeia por um cheeseburger com batata frita numa tábua de madeira.",
    tags: ["burger", "batata frita", "close", "movimento"],
    dishes: ["cheeseburger", "batata frita"],
    quality: 7,
  },
  {
    file: "carne-na-brasa.mp4",
    kind: "video",
    contentType: "video/mp4",
    durationSec: 12,
    description: "Vídeo: carne assando na grelha sobre a brasa, câmera parada.",
    tags: ["grelha", "brasa", "carne", "bastidor"],
    dishes: [],
    quality: 6,
  },
];

export const demoMediaPath = (file: string) => `${DEMO_MEDIA_DIR}${file}`;

/** Trechos de fallback para vídeo (sem análise do Gemini): o vídeo inteiro em pedaços de até 5 s. */
export function fallbackScenes(durationSec: number | undefined, description: string) {
  const total = Math.max(1, durationSec ?? 5);
  const scenes: Array<{ start: number; end: number; description: string; score: number }> = [];
  for (let start = 0; start < total && scenes.length < 3; start += 5)
    scenes.push({ start, end: Math.min(total, start + 5), description, score: 0.5 });
  return scenes;
}
