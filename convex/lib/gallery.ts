// Galeria (biblioteca de mídia): regras puras do pipeline de ingestão, usadas no Convex, na UI e nos testes.
// A galeria é a base de conhecimento visual da Nina: ela só monta post com o que está aqui.
import { isFoodNiche } from "./niche";
import { normalizeTag, corta } from "./text";

const MB = 1024 * 1024;

/**
 * Teto por arquivo. A análise manda o arquivo inline para o Gemini (base64 cresce ~33%, ~20 MB por
 * request), então o limite real é 14 MB: a tela, o chat e o servidor usam o mesmo número.
 */
export const MAX_MEDIA_BYTES = 14 * MB;
export const MAX_MEDIA_MB = MAX_MEDIA_BYTES / MB;
/** Lado maior da foto depois da compressão no navegador (Instagram usa até 1440 px). */
export const MAX_IMAGE_SIDE = 2048;
/** Foto acima disto é recomprimida no navegador antes de subir. */
export const COMPRESS_ABOVE_BYTES = 3 * MB;

const EXT_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  "3gp": "video/3gpp",
};

/** Tipo do arquivo: o que o navegador informou ou, vazio (HEIC no Chrome, alguns arrastos), pela extensão. */
export function mediaMime(filename: string, declared: string | undefined | null): string {
  const clean = (declared ?? "").split(";")[0].trim().toLowerCase();
  if (clean && clean !== "application/octet-stream") return clean;
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  return EXT_MIME[ext] ?? clean;
}

export const isHeic = (mime: string) => /^image\/hei[cf]/.test(mime);

export const HEIC_MESSAGE =
  "Foto em HEIC (formato do iPhone) não abre aqui. Mande pelo WhatsApp ou Telegram, que já convertem, ou no iPhone use Ajustes, Câmera, Formatos, Mais compatível.";

/** No chat: o arquivo HEIC chegou como documento (a foto normal já vem em JPG). */
export const HEIC_CHAT_MESSAGE =
  "Essa foto veio em HEIC, que não abre na galeria. Mande como foto normal (não como arquivo) que eu guardo.";

/** Problema do arquivo antes de subir/gravar (null = pode seguir). */
export function fileProblem(mime: string, size: number): string | null {
  if (isHeic(mime)) return HEIC_MESSAGE;
  if (!/^(image|video)\//.test(mime)) return "Envie apenas fotos ou vídeos.";
  if (size > MAX_MEDIA_BYTES)
    return mime.startsWith("video/")
      ? `Vídeo acima de ${MAX_MEDIA_MB} MB. Corte um trecho de até 1 minuto e envie de novo.`
      : `Foto acima de ${MAX_MEDIA_MB} MB. Envie uma versão menor.`;
  return null;
}

/** Nova a análise sobe escalonada: N arquivos de uma vez não viram N chamadas simultâneas ao Gemini. */
export function analysisDelayMs(queued: number): number {
  return Math.min(Math.max(0, queued), 20) * 4000;
}

/** Tentativas da análise (a primeira + retentativas agendadas). */
export const MAX_ANALYSIS_ATTEMPTS = 3;
/** Espera antes da tentativa `next` (2 = primeira retentativa). null = acabou. */
export function retryDelayMs(next: number): number | null {
  if (next < 2 || next > MAX_ANALYSIS_ATTEMPTS) return null;
  return next === 2 ? 60_000 : 5 * 60_000;
}
/**
 * Análise que passou disto em "analisando" travou (a action caiu): o vigia marca como falha. Logo acima do
 * limite de 10 min de uma action do Convex (o Gemini com retentativas internas chega a ~8 min).
 */
export const STUCK_AFTER_MS = 11 * 60_000;

/** Erro técnico da análise → motivo que o dono entende. */
export function friendlyAnalysisError(raw: string): string {
  const m = raw.toLowerCase();
  if (/acima de|too large|payload|request entity/.test(m)) return `Arquivo grande demais para a Nina assistir (até ${MAX_MEDIA_MB} MB).`;
  if (/não encontrado|not found/.test(m)) return "O arquivo sumiu do armazenamento. Envie de novo.";
  if (/429|quota|rate|resource_exhausted|sobrecarga|503|overloaded|unavailable/.test(m))
    return "A Nina está com fila cheia agora. Tente de novo em alguns minutos.";
  if (/timeout|timed out|abort|demorou|travou/.test(m)) return "A análise demorou demais. Tente de novo.";
  if (/unsupported|mime|formato|invalid argument|400/.test(m)) return "A Nina não conseguiu abrir este formato. Envie em JPG ou MP4.";
  return "A Nina não conseguiu assistir este arquivo. Tente de novo.";
}

export type GalleryItem = {
  status: "pendente" | "analisando" | "pronto" | "erro";
  analysisStartedAt?: number;
  excluded?: boolean;
};

/** Estado que a tela mostra para cada arquivo. */
export type MediaState = "na_fila" | "analisando" | "pronto" | "falhou" | "nao_usar";
export function mediaState(m: GalleryItem, now: number): MediaState {
  if (m.excluded) return "nao_usar";
  if (m.status === "pronto") return "pronto";
  if (m.status === "erro") return "falhou";
  if (m.status === "analisando") return m.analysisStartedAt && now - m.analysisStartedAt > STUCK_AFTER_MS ? "falhou" : "analisando";
  return "na_fila";
}

/** Pode entrar num post: analisada e não marcada "não usar". */
export const usableMedia = <M extends GalleryItem>(m: M) => m.status === "pronto" && !m.excluded;

// ---------- O que falta na galeria ----------

/** Tipos de cena que todo perfil precisa variar. `words`: sinônimos procurados nas tags/descrição. */
type Shot = { key: string; label: string; words: string[] };
const FOOD_SHOTS: Shot[] = [
  {
    key: "prato",
    label: "pratos",
    words: ["prato", "burger", "hamburguer", "lanche", "pizza", "comida", "porcao", "sobremesa", "close", "batata", "smash", "queijo"],
  },
  {
    key: "bebida",
    label: "bebida",
    words: ["bebida", "drink", "suco", "cerveja", "chopp", "cafe", "refrigerante", "milkshake", "shake", "vinho", "coquetel", "copo"],
  },
  {
    key: "equipe",
    label: "equipe",
    words: ["equipe", "funcionario", "cozinheiro", "chef", "garcom", "atendente", "pessoas", "time", "dono", "barista"],
  },
  {
    key: "salao",
    label: "salão",
    words: ["salao", "mesa", "mesas", "ambiente", "interior", "balcao", "decoracao", "clientes", "salao cheio"],
  },
  {
    key: "bastidor",
    label: "bastidores",
    words: ["bastidor", "bastidores", "chapa", "cozinha", "preparo", "maos", "montagem", "forno", "fritura"],
  },
  { key: "fachada", label: "fachada", words: ["fachada", "entrada", "rua", "letreiro", "vitrine", "porta"] },
];
const GENERAL_SHOTS: Shot[] = [
  { key: "produto", label: "produtos", words: ["produto", "close", "vitrine", "detalhe", "peca", "item", "embalagem", "resultado"] },
  {
    key: "servico",
    label: "serviço em ação",
    words: ["servico", "atendimento", "maos", "acao", "aplicacao", "corte", "antes", "depois", "processo"],
  },
  { key: "equipe", label: "equipe", words: ["equipe", "funcionario", "atendente", "pessoas", "time", "dono", "profissional"] },
  { key: "ambiente", label: "ambiente", words: ["ambiente", "interior", "loja", "salao", "espaco", "balcao", "decoracao", "estudio"] },
  { key: "bastidor", label: "bastidores", words: ["bastidor", "bastidores", "preparo", "montagem", "oficina", "estoque", "producao"] },
  { key: "fachada", label: "fachada", words: ["fachada", "entrada", "rua", "letreiro", "porta"] },
];

export const shotsFor = (niche: string | undefined | null) => (isFoodNiche(niche) ? FOOD_SHOTS : GENERAL_SHOTS);
/** Chaves válidas de cena (para o prompt da Nina e para a correção manual). */
export const shotKeys = (niche: string | undefined | null) => shotsFor(niche).map((s) => s.key);

type Describable = GalleryItem & { tags?: string[]; dishes?: string[]; description?: string; shots?: string[] };

/** Cenas que a mídia cobre: o que a Nina marcou (`shots`) ou, em mídia antiga, deduzido das tags. */
export function shotsOf(m: Describable, niche: string | undefined | null): string[] {
  const shots = shotsFor(niche);
  if (m.shots?.length) return m.shots.filter((k) => shots.some((s) => s.key === k));
  const words = new Set(normalizeTag([...(m.tags ?? []), m.description ?? ""].join(" ")).split(" "));
  const found = shots.filter((s) =>
    s.words.some((w) => (w.includes(" ") ? normalizeTag((m.tags ?? []).join(" ")).includes(w) : words.has(w))),
  );
  // Prato listado já conta como foto de prato/produto.
  if (m.dishes?.length && !found.some((s) => s === shots[0])) found.unshift(shots[0]);
  return found.map((s) => s.key);
}

/** Rótulos do que ainda falta (só conta mídia pronta e liberada). */
export function missingShots(media: Describable[], niche: string | undefined | null): string[] {
  const covered = new Set(media.filter(usableMedia).flatMap((m) => shotsOf(m, niche)));
  return shotsFor(niche)
    .filter((s) => !covered.has(s.key))
    .map((s) => s.label);
}

/** "pratos, equipe e salão" */
export function joinPt(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} e ${items.at(-1)}`;
}

// ---------- Cardápio e correção do dono ----------

/**
 * Liga o que a Nina viu aos itens do cardápio: "smash duplo" vira "Smash Duplo" (nome do cardápio)
 * quando casa por palavras. O que não casa fica como a Nina escreveu.
 */
export function linkToMenu(dishes: string[], menu: string[]): string[] {
  const out: string[] = [];
  for (const d of dishes) {
    const dn = normalizeTag(d);
    if (!dn) continue;
    const hit = menu.find((item) => {
      const mn = normalizeTag(item);
      if (!mn) return false;
      if (mn === dn || mn.includes(dn) || dn.includes(mn)) return true;
      const mw = mn.split(" ").filter((w) => w.length > 2);
      const dw = new Set(dn.split(" "));
      return mw.length > 0 && mw.filter((w) => dw.has(w)).length / mw.length >= 0.6;
    });
    const name = hit ?? d.trim();
    if (!out.some((x) => normalizeTag(x) === normalizeTag(name))) out.push(name);
  }
  return out;
}

/** Correção manual: tags curtas, minúsculas, sem repetir. */
export function cleanTags(raw: string[], max = 12): string[] {
  const out: string[] = [];
  for (const t of raw) {
    const tag = corta(t.replace(/\s+/g, " ").trim().toLowerCase(), 40);
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out.slice(0, max);
}

/** Nomes que o dono já usou (cardápio + correções) para a Nina reaproveitar na próxima análise. */
export function vocabularyHint(menu: string[], corrected: string[][]): string {
  const names = linkToMenu([...menu, ...corrected.flat()], []).slice(0, 30);
  return names.length ? ` Nomes que o dono usa (use exatamente estes quando o item aparecer): ${names.join("; ")}.` : "";
}

/** Confirmação curta no chat quando a Nina termina de assistir o que o dono mandou. */
type Seen = { kind: "image" | "video"; description?: string; dishes?: string[]; tags?: string[] };

/** O que a foto mostra, em poucas palavras ("" = não deu para dizer). */
function seenIn(m: Seen): string {
  // Sem Gemini a descrição é só um aviso técnico: aí vale o que as tags dizem.
  const described = m.description && !/^tags geradas/i.test(m.description) ? m.description.replace(/\.$/, "") : "";
  // Nome de prato mantém a grafia do cardápio; a descrição entra no meio da frase (minúscula).
  const what = m.dishes?.length
    ? joinPt(m.dishes.slice(0, 2))
    : described
      ? described.charAt(0).toLowerCase() + described.slice(1)
      : joinPt((m.tags ?? []).slice(0, 3));
  return what.length > 120 ? `${corta(what, 117).trimEnd()}...` : what;
}

/** Negócio real: recebi, o que vi e o que acontece com ela. */
export function receivedText(m: Seen, making: boolean): string {
  const seen = seenIn(m);
  const got = m.kind === "video" ? "Recebi seu vídeo" : "Recebi sua foto";
  const what = seen ? `${got}: parece ser ${seen}. Se errei, me diga.` : `${got}.`;
  return `${what}\n\n${making ? "Vou fazer um post com ela e já te mostro." : "Guardei para um dos próximos posts. Se quiser um agora, é só me pedir."}`;
}

export function savedInGalleryText(m: Seen): string {
  const short = seenIn(m);
  return short
    ? `Guardei na sua galeria: parece ser ${short}. Errei? Corrija em Posts, Fotos e vídeos.`
    : `Guardei ${m.kind === "video" ? "o vídeo" : "a foto"} na sua galeria.`;
}

export const duplicateText = (video: boolean) => `${video ? "Esse vídeo" : "Essa foto"} já estava na sua galeria. Não guardei de novo.`;
