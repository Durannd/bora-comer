// QA-T6: edição do post inteiro pela conversa (lógica pura, testada em tests/t6-post-edit.test.ts).
// Uma edição por chamada: texto na tela de um slide/cena, título, hashtags, chamada (CTA), foto, ordem,
// remover e encurtar o Reel. O servidor aplica aqui, no post atual; o modelo nunca reescreve o post.
// Mapa slide ↔ corte: o slide i mostra o corte i (capa = slide 1, com o gancho como título); num carrossel
// com chamada, o último slide é a chamada. No Reel, a cena i é o corte i e a capa é o gancho.
import { corta } from "./text";
import { palavraForte } from "./destaque";
import { realcesValidos } from "./realce";
import type { OpcoesArte } from "./looks";
import { balanced, isText, LIMITS, moveItem, parseHashtags, renumberSlides, textLayer, type Layer, type Slide, type TextLayer } from "./slides";
import { APARENCIA_FEITA, APARENCIAS, destacarNosSlides, mudarAparencia, tirarDestaque, type Aparencia } from "./visual";

export type EditTake = { mediaId: string; start: number; end: number; overlay: string };
export type EditablePost = {
  format: "reel" | "carrossel" | "foto";
  title: string;
  hook: string;
  takes: EditTake[];
  caption: string;
  hashtags: string[];
  cta: { channel: string; text: string };
  slides?: Slide[];
  aspect?: "1:1" | "4:5" | "9:16";
  look?: { brand?: string; arte?: OpcoesArte };
};

export type PostEdit = {
  /** "capa", "chamada" ou o número do slide/cena (1 = o primeiro). */
  onde?: string;
  texto?: string;
  /** Tira o texto do slide/cena `onde`. */
  tirar_texto?: boolean;
  titulo?: string;
  hashtags_por?: string;
  hashtags_tirar?: string;
  chamada_canal?: string;
  chamada_texto?: string;
  /** Mídia nova do slide `onde` (id já escolhido na galeria pelo servidor). */
  mediaId?: string;
  mediaKind?: "image" | "video";
  mediaSeconds?: number;
  mover_para?: number;
  /** QA-T7 · C09: troca de lugar com este slide/cena ("inverte o 1 com o 3"). */
  trocar_com?: number;
  remover?: boolean;
  encurtar?: boolean;
  /** Palavra ou trecho para destacar ("smash", "o preço"); `onde` limita a um slide. */
  destacar?: string;
  destaque_cor?: string;
  destaque_jeito?: string;
  tirar_destaque?: boolean;
  aparencia?: string;
};
/** Mudança só de visual: precisa dos slides prontos (quem chama põe os do roteiro quando o post ainda não tem). */
export const pedeVisual = (e: PostEdit) => Boolean(e.destacar || e.tirar_destaque || e.aparencia);

export type EditResult =
  | { erro: string }
  | {
      patch: Partial<Pick<EditablePost, "title" | "hook" | "takes" | "caption" | "hashtags" | "cta" | "slides">>;
      /** O que mudou, em linguagem de dono ("Slide 2: “a” → “b”"). */
      changes: string[];
      /** Mexeu no que aparece na tela (imagens/vídeo precisam ser refeitos). */
      screen: boolean;
    };

/** Canais de chamada que o post aceita (o servidor confere se o negócio tem o contato). */
export const CTA_CHANNELS = ["whatsapp", "ifood", "instagram", "site"] as const;
export const CTA_DEFAULT_TEXT: Record<string, string> = {
  whatsapp: "Peça pelo WhatsApp",
  ifood: "Peça no iFood",
  instagram: "Chama no direct",
  site: "Peça pelo site",
};
// M5: fora de comida a chamada não manda "pedir". O nicho não chega aqui: a chamada atual diz o tom
// (o post de comida já sai com "Peça…"; o de salão/loja, com "Chama…"/"Fale…").
const CTA_NEUTRAL_TEXT: Record<string, string> = {
  whatsapp: "Chama no WhatsApp",
  ifood: "Peça no iFood",
  instagram: "Chama no direct",
  site: "Saiba mais no site",
};
export const ctaDefaultText = (channel: string, previous: string | undefined) =>
  (/^\s*(pe[çc]a|pede|encomend)/i.test(previous ?? "") ? CTA_DEFAULT_TEXT : CTA_NEUTRAL_TEXT)[channel];
export const CTA_LABEL: Record<string, string> = { whatsapp: "WhatsApp", ifood: "iFood", instagram: "direct do Instagram", site: "site" };

export function ctaChannelOf(raw: string | undefined): string | null {
  const s = norm(raw ?? "");
  if (!s) return null;
  if (/whats|zap/.test(s)) return "whatsapp";
  if (/ifood/.test(s)) return "ifood";
  if (/insta|direct|dm/.test(s)) return "instagram";
  if (/site|link|cardapio online/.test(s)) return "site";
  return null;
}

export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9#\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const q = (s: string, max = 80) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t ? `“${t.length > max ? `${corta(t, max - 1)}…` : t}”` : "(sem texto)";
};

const ORDINAL: Record<string, number> = {
  primeiro: 1, primeira: 1, segundo: 2, segunda: 2, terceiro: 3, terceira: 3, quarto: 4, quarta: 4, quinto: 5, quinta: 5,
  sexto: 6, sexta: 6, setimo: 7, setima: 7, oitavo: 8, oitava: 8, nono: 9, nona: 9, decimo: 10, decima: 10,
};

/** Quantos slides/cenas o post mostra e qual é o da chamada (carrossel com mais de 1 corte). */
export function sceneLayout(post: Pick<EditablePost, "format" | "takes" | "slides" | "cta">): { count: number; ctaIndex: number | null } {
  if (post.format === "reel") return { count: post.takes.length, ctaIndex: null };
  if (post.slides?.length) {
    const i = post.slides.findIndex((s) => s.layers.some((l) => isText(l) && l.role === "cta"));
    return { count: post.slides.length, ctaIndex: i >= 0 ? i : null };
  }
  const many = post.format === "carrossel" && post.takes.length > 1 && Boolean(post.cta.text.trim());
  return { count: post.takes.length + (many ? 1 : 0), ctaIndex: many ? post.takes.length : null };
}

/** "capa" → 0; "2", "2º", "segundo" → 1; "chamada"/"último" → o slide da chamada. null = não entendi. */
export function sceneIndex(post: Pick<EditablePost, "format" | "takes" | "slides" | "cta">, onde: string | undefined): number | "capa" | null {
  const s = norm(onde ?? "");
  if (!s) return null;
  const { count, ctaIndex } = sceneLayout(post);
  if (/capa|gancho|abertura|titulo do slide/.test(s)) return "capa";
  if (/chamada|cta|final|ultim/.test(s)) return ctaIndex ?? (count ? count - 1 : null);
  const n = /(\d{1,2})/.exec(s)?.[1];
  const k = n ? Number(n) : Object.entries(ORDINAL).find(([w]) => new RegExp(`\\b${w}\\b`).test(s))?.[1];
  if (!k || k < 1 || k > count) return null;
  return k - 1;
}

const MAIN_ROLES = new Set(["titulo", "corpo", "cta"]);
/** A camada de texto principal do slide (título, corpo ou chamada; sem número nem "arrasta"). */
function mainLayerIndex(slide: Slide): number {
  const byRole = slide.layers.findIndex((l) => isText(l) && l.role !== undefined && MAIN_ROLES.has(l.role));
  if (byRole >= 0) return byRole;
  return slide.layers.findIndex((l) => isText(l) && !l.role);
}

const renumber = renumberSlides;

function setSlideText(slide: Slide, text: string, role: TextLayer["role"]): Slide {
  const i = mainLayerIndex(slide);
  if (!text) return i < 0 ? slide : { ...slide, layers: slide.layers.filter((_, j) => j !== i) };
  if (i < 0) {
    const layer = textLayer(balanced(text, 0.064), { size: 0.064, weight: 800, bgColor: "#23170fcc", align: "left", x: 0.5, y: 0.84, role: role ?? "corpo" });
    return { ...slide, layers: [...slide.layers, layer] };
  }
  const l = slide.layers[i] as TextLayer;
  const { realces, ...resto } = l;
  // A palavra destacada saiu da frase: o destaque passa para a que importa na frase nova, do mesmo jeito.
  const ficam = realcesValidos(text, realces);
  const outra = !ficam.length && realces?.length && !l.realcesDoDono ? palavraForte(text) : undefined;
  const novos = outra ? realcesValidos(text, [{ trecho: outra.trecho, modo: realces![0].modo }]) : ficam;
  const pronto = l.estilo?.fina ? text : balanced(text, l.size, l.maxWidth, l.font === "display");
  return { ...slide, layers: slide.layers.map((x, j) => (j === i ? ({ ...resto, text: pronto, ...(novos.length ? { realces: novos } : {}) } as Layer) : x)) };
}

const label = (post: EditablePost, i: number | "capa") =>
  i === "capa" ? "Capa" : post.format === "reel" ? `Cena ${i + 1}` : `Slide ${i + 1}`;

/** Aplica UMA edição. Erro em linguagem de dono quando não dá (o modelo repassa ou pergunta). */
/**
 * Índice do take que corresponde ao slide `si` (carrossel). Igual ao índice quando as fotos batem; depois de
 * o editor reordenar os slides (os takes ficam na ordem antiga), o take com a mesma foto do slide.
 */
export function takeOfSlide(takes: Array<{ mediaId: string }>, slides: Array<{ mediaId?: string }>, si: number): number {
  const media = slides[si]?.mediaId;
  if (!media || takes[si]?.mediaId === media) return si;
  const same = takes.map((t, j) => (t.mediaId === media ? j : -1)).filter((j) => j >= 0);
  if (!same.length) return si;
  // Foto repetida em mais de um take: o mais perto da posição do slide.
  return same.reduce((best, j) => (Math.abs(j - si) < Math.abs(best - si) ? j : best));
}

export function applyPostEdit(post: EditablePost, edit: PostEdit): EditResult {
  const changes: string[] = [];
  const patch: Extract<EditResult, { patch: unknown }>["patch"] = {};
  let screen = false;
  const slides = post.slides?.length ? post.slides.map((s) => ({ ...s, layers: [...s.layers] })) : undefined;
  let takes = post.takes.map((t) => ({ ...t }));
  const where = edit.onde !== undefined && edit.onde !== "" ? sceneIndex(post, edit.onde) : null;
  const needsWhere = edit.texto !== undefined || edit.tirar_texto || edit.mediaId || edit.mover_para !== undefined || edit.trocar_com !== undefined || edit.remover;
  if (needsWhere && where === null) {
    const { count } = sceneLayout(post);
    return { erro: `diga qual ${post.format === "reel" ? "cena" : "slide"} (de 1 a ${count}, "capa" ou "chamada")` };
  }

  if (edit.titulo !== undefined) {
    const t = corta(edit.titulo.replace(/\s+/g, " ").trim(), 120);
    if (t.length < 3) return { erro: "o título novo ficou vazio" };
    if (t !== post.title) {
      patch.title = t;
      changes.push(`Título: ${q(post.title)} → ${q(t)}`);
    }
  }

  if (edit.hashtags_tirar !== undefined || edit.hashtags_por !== undefined) {
    const out = new Set(parseHashtags(edit.hashtags_tirar ?? "").map((h) => norm(h)));
    const kept = post.hashtags.filter((h) => !out.has(norm(h)));
    const missing = [...out].filter((h) => !post.hashtags.some((x) => norm(x) === h));
    if (out.size && missing.length === out.size) return { erro: `o post não tem ${[...out].join(", ")}; as hashtags dele são ${post.hashtags.join(" ") || "nenhuma"}` };
    const next = parseHashtags([...kept, ...parseHashtags(edit.hashtags_por ?? "")].join(" "));
    if (next.length > LIMITS.hashtags) return { erro: `no máximo ${LIMITS.hashtags} hashtags` };
    if (next.join(" ") !== post.hashtags.join(" ")) {
      patch.hashtags = next;
      changes.push(`Hashtags: ${post.hashtags.join(" ") || "(nenhuma)"} → ${next.join(" ") || "(nenhuma)"}`);
    }
  }

  if (edit.chamada_canal !== undefined || edit.chamada_texto !== undefined) {
    const channel = edit.chamada_canal ? ctaChannelOf(edit.chamada_canal) : post.cta.channel;
    if (!channel) return { erro: "canal da chamada: WhatsApp, iFood, direct do Instagram ou site" };
    const changedChannel = channel !== post.cta.channel;
    const text = corta(edit.chamada_texto?.trim() || (changedChannel ? ctaDefaultText(channel, post.cta.text) : post.cta.text), 80);
    if (channel !== post.cta.channel || text !== post.cta.text) {
      patch.cta = { channel, text };
      changes.push(
        changedChannel
          ? `Chamada: ${CTA_LABEL[post.cta.channel] ?? post.cta.channel} → ${CTA_LABEL[channel]} (${q(text)})`
          : `Chamada: ${q(post.cta.text)} → ${q(text)}`,
      );
      // A legenda que repetia a chamada antiga ("Peça pelo WhatsApp!") acompanha.
      if (changedChannel && post.cta.text && post.caption.includes(post.cta.text)) {
        patch.caption = post.caption.split(post.cta.text).join(text);
        changes.push(`Legenda: ${q(post.cta.text)} → ${q(text)}`);
      }
      // O slide da chamada (carrossel/Reel) mostra o texto novo.
      const { ctaIndex } = sceneLayout(post);
      if (slides && ctaIndex !== null) slides[ctaIndex] = setSlideText(slides[ctaIndex], text, "cta");
      screen = true;
    }
  }

  if (where !== null && (edit.texto !== undefined || edit.tirar_texto)) {
    const text = edit.tirar_texto ? "" : corta((edit.texto ?? "").replace(/\s+/g, " ").trim(), LIMITS.text);
    if (!edit.tirar_texto && !text) return { erro: "diga o texto novo (ou peça para tirar o texto)" };
    const { ctaIndex } = sceneLayout(post);
    const i = where === "capa" ? 0 : where;
    let before: string;
    if (where === "capa" || (post.format !== "reel" && i === 0)) {
      before = post.hook;
      patch.hook = corta(text, 140);
    } else if (i === ctaIndex) {
      before = post.cta.text;
      patch.cta = { ...(patch.cta ?? post.cta), text: corta(text, 80) };
    } else {
      const ti = post.format !== "reel" && slides ? takeOfSlide(takes, slides, i) : i;
      if (!takes[ti]) return { erro: "esse slide não existe" };
      before = takes[ti].overlay;
      takes[ti] = { ...takes[ti], overlay: corta(text, 120) };
      patch.takes = takes;
    }
    // Reel: a capa (slide 0) é o gancho; a cena i não tem slide. Carrossel/foto: o slide i.
    const si = post.format === "reel" ? (where === "capa" ? 0 : -1) : i;
    if (slides && si >= 0 && slides[si])
      slides[si] = setSlideText(slides[si], text, si === 0 ? "titulo" : i === ctaIndex ? "cta" : "corpo");
    if (before.trim() === text) return { erro: "esse já é o texto dele" };
    changes.push(`${label(post, where)}: ${q(before)} → ${q(text)}`);
    screen = true;
  }

  if (where !== null && edit.mediaId) {
    const si0 = where === "capa" ? 0 : where;
    const { ctaIndex } = sceneLayout(post);
    if (si0 === ctaIndex) return { erro: "o slide da chamada usa a foto da capa; diga outro slide" };
    // QA N-16: o editor reordena os slides sem reordenar os takes; a cena certa é a que tem a foto do slide.
    const i = post.format !== "reel" && slides ? takeOfSlide(takes, slides, si0) : si0;
    if (!takes[i]) return { erro: "esse slide não existe" };
    if (takes[i].mediaId === edit.mediaId && (!slides?.[si0] || slides[si0].mediaId === edit.mediaId)) return { erro: "esse slide já usa essa foto" };
    const seconds = Math.max(1, takes[i].end - takes[i].start);
    const len = edit.mediaKind === "video" && edit.mediaSeconds ? Math.min(seconds, edit.mediaSeconds) : seconds;
    takes[i] = { ...takes[i], mediaId: edit.mediaId, start: 0, end: len };
    patch.takes = takes;
    const si = post.format === "reel" ? (i === 0 ? 0 : -1) : si0;
    if (slides && si >= 0 && slides[si]) {
      const { publicPath: _p, frameAt: _f, ...rest } = slides[si];
      void _p;
      void _f;
      slides[si] = { ...rest, mediaId: edit.mediaId, ...(edit.mediaKind === "video" ? { frameAt: 0 } : {}) };
    }
    changes.push(`${label(post, where)}: foto trocada`);
    screen = true;
  }

  if (where !== null && edit.mover_para !== undefined) {
    const from = where === "capa" ? 0 : where;
    const to = Math.round(edit.mover_para) - 1;
    const { ctaIndex } = sceneLayout(post);
    if (to < 0 || to >= takes.length) return { erro: `posição de 1 a ${takes.length}` };
    if (from === ctaIndex) return { erro: "a chamada fica sempre no fim" };
    if (from === to) return { erro: "ele já está nessa posição" };
    takes = moveItem(takes, from, to);
    patch.takes = takes;
    if (slides && post.format !== "reel") patch.slides = renumber(moveItem(slides, from, to));
    changes.push(`${label(post, from)} foi para a posição ${to + 1}`);
    screen = true;
  }

  if (where !== null && edit.trocar_com !== undefined) {
    const a = where === "capa" ? 0 : where;
    const b = Math.round(edit.trocar_com) - 1;
    const { ctaIndex } = sceneLayout(post);
    if (b < 0 || b >= takes.length) return { erro: `posição de 1 a ${takes.length}` };
    if (a === ctaIndex || b === ctaIndex) return { erro: "a chamada fica sempre no fim" };
    if (a === b) return { erro: "é o mesmo slide" };
    const swap = <T,>(xs: T[]) => xs.map((x, i) => (i === a ? xs[b] : i === b ? xs[a] : x));
    takes = swap(takes);
    patch.takes = takes;
    if (slides && post.format !== "reel") patch.slides = renumber(swap(slides));
    changes.push(`${label(post, a)} e ${label(post, b).toLowerCase()} trocaram de lugar`);
    screen = true;
  }

  if (where !== null && edit.remover) {
    const i = where === "capa" ? 0 : where;
    const { ctaIndex } = sceneLayout(post);
    if (i === ctaIndex) {
      if (!slides) return { erro: "para tirar o slide da chamada, peça para tirar o texto da chamada" };
      patch.slides = renumber(slides.filter((_, j) => j !== i));
    } else {
      if (takes.length <= 1) return { erro: `o post precisa de pelo menos ${post.format === "reel" ? "1 cena" : "1 slide"}` };
      takes = takes.filter((_, j) => j !== i);
      patch.takes = takes;
      if (slides && post.format !== "reel") patch.slides = renumber(slides.filter((_, j) => j !== i));
    }
    changes.push(`${label(post, i)} removido (${q(i === ctaIndex ? post.cta.text : post.takes[i].overlay || (i === 0 ? post.hook : ""))})`);
    screen = true;
  }

  if (edit.encurtar) {
    if (post.format !== "reel") return { erro: "só o Reel encurta assim; num carrossel, tire um slide ou encurte a legenda" };
    const secs = (ts: EditTake[]) => ts.reduce((s, t) => s + Math.max(0, t.end - t.start), 0);
    const before = secs(takes);
    let next = takes.map((t) => {
      const d = t.end - t.start;
      return d > 1.6 ? { ...t, end: t.start + Math.max(1.5, Math.round(d * 0.7 * 10) / 10) } : t;
    });
    if (secs(next) > 15 && next.length > 3) next = next.slice(0, Math.max(3, next.length - 1));
    if (secs(next) >= before - 0.3) return { erro: "o Reel já está no mínimo; dá para tirar uma cena" };
    takes = next;
    patch.takes = takes;
    changes.push(`Vídeo: ${Math.round(before)} s → ${Math.round(secs(takes))} s`);
    screen = true;
  }

  if (slides && !patch.slides && screen) patch.slides = slides;

  if (pedeVisual(edit)) {
    if (post.format === "reel") return { erro: "destaque, fundo e letra mudam assim só em carrossel e foto; no Reel, dá para pedir outro estilo do vídeo" };
    let atuais = patch.slides ?? slides;
    if (!atuais) return { erro: "a arte desse post ainda não ficou pronta; tente de novo em um instante" };
    if (edit.onde && where === null) return { erro: `diga qual slide (de 1 a ${sceneLayout(post).count}, "capa" ou "chamada")` };
    const alvo = where === null ? undefined : where === "capa" ? 0 : where;
    if (edit.aparencia) {
      const a = APARENCIAS.find((x) => x === edit.aparencia) as Aparencia | undefined;
      if (!a) return { erro: `aparencia: ${APARENCIAS.join(", ")}` };
      const r = mudarAparencia(atuais, a, { aspect: post.aspect, brand: post.look?.brand, arte: post.look?.arte });
      if ("erro" in r) return r;
      atuais = r.slides;
      changes.push(`Visual: ${APARENCIA_FEITA[a]} em todos os slides`);
    }
    if (edit.tirar_destaque) {
      const r = tirarDestaque(atuais, alvo);
      if (!r.quantos) return { erro: "não há palavra em destaque para tirar" };
      atuais = r.slides;
      changes.push(alvo === undefined ? "Destaque de palavra tirado" : `${label(post, alvo)}: destaque tirado`);
    } else if (edit.destacar) {
      const r = destacarNosSlides(atuais, { trecho: edit.destacar, cor: edit.destaque_cor, jeito: edit.destaque_jeito, onde: alvo });
      if ("erro" in r) return r;
      atuais = r.slides;
      changes.push(...r.feitos.map((f) => `${label(post, f.slide)}: ${q(f.trecho, 40)} em destaque${edit.destaque_cor ? ` (${edit.destaque_cor})` : ""}`));
    }
    patch.slides = atuais;
    screen = true;
  }
  if (!changes.length) return { erro: "nada mudou: diga o que trocar (texto de um slide, título, hashtags, chamada, foto, ordem, destaque, visual)" };
  return { patch, changes, screen };
}

// ---------- Foto por descrição ----------

export type GalleryCandidate = {
  _id: string;
  kind: "image" | "video";
  filename: string;
  description?: string;
  tags?: string[];
  dishes?: string[];
  shots?: string[];
  durationSec?: number;
};

const STOP = new Set(["a", "o", "as", "os", "da", "do", "das", "dos", "de", "foto", "fotos", "video", "imagem", "com", "um", "uma", "no", "na", "e", "que", "pra", "para", "aquela", "aquele", "essa", "esse"]);
const stem = (w: string) => w.replace(/(oes|aes|s)$/, "");

/** Melhor mídia da galeria para a descrição ("a foto do entregador"); empate = pergunta (lista as opções). */
export function pickMedia(desc: string, media: GalleryCandidate[], exclude: string[] = []): { media: GalleryCandidate } | { erro: string } {
  const words = norm(desc)
    .split(" ")
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map(stem);
  if (!words.length) return { erro: "descreva a foto (ex.: a do entregador, a do milkshake)" };
  const scored = media
    .filter((m) => !exclude.includes(m._id))
    .map((m) => {
      const hay = norm([m.description ?? "", ...(m.tags ?? []), ...(m.dishes ?? []), ...(m.shots ?? []), m.filename.replace(/[-_.]/g, " ")].join(" "))
        .split(" ")
        .map(stem);
      const set = new Set(hay);
      const score = words.reduce((s, w) => s + (set.has(w) ? 2 : hay.some((h) => h.length > 3 && (h.startsWith(w) || w.startsWith(h))) ? 1 : 0), 0);
      return { m, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return { erro: `não achei na galeria uma foto de ${desc.trim()}; mande a foto aqui que eu guardo` };
  if (scored[1] && scored[1].score === scored[0].score) {
    const opts = scored.filter((x) => x.score === scored[0].score).slice(0, 3);
    return { erro: `achei mais de uma: ${opts.map((x) => q(x.m.description ?? x.m.filename, 60)).join(", ")}; pergunte ao dono qual` };
  }
  return { media: scored[0].m };
}
