// Story do Instagram, o que acompanha um post e o avulso: se vale a pena, quando sai e por quê, a arte 9:16 do que
// acompanha (a do avulso está em lib/storyArte) e a retomada de uma publicação interrompida. Puro.
//
// O que a pesquisa sustenta (12/2026):
// - Story aparece para quem já segue, na ordem de quem mais toca, curte e responde; serve pouco para ser descoberto.
//   https://about.instagram.com/blog/announcements/instagram-ranking-explained
//   https://transparency.meta.com/features/explaining-ranking/ig-stories/
// - Repetir o post no story não aumenta de forma relevante o alcance do post (Adam Mosseri, Instagram).
//   https://www.socialmediatoday.com/news/instagram-chief-debunks-popular-engagement-hack/816781/
// - Fica 24 horas no ar, e quanto mais stories seguidos, mais a pessoa vai saindo.
//   https://www.socialinsider.io/social-media-benchmarks/instagram-stories-benchmarks
// O que é hipótese nossa: os horários de story por ramo (lib/postingTimes), o intervalo entre stories e o limite de
// espera. Por isso nada aqui promete resultado ao dono.
import { direcaoPadrao, paletaDe } from "./direcao";
import { PAR_FONTES, type Fonte } from "./arte";
import { fitsOpeningHours, type OpeningHours } from "./openingHours";
import { slotLabel, suggestSlots } from "./postingTimes";
import { ASPECTS, imageLayer, slideTexts, textLayer, type Aspect, type Slide, type TextoEstilo } from "./slides";
import { expiresAt } from "./validity";
import { weekdayOf, weekdaysCited } from "./weekdayText";

const MIN = 60000;
const HOUR = 60 * MIN;
const TZ_OFFSET = -3 * HOUR; // Brasília

/** O que o Instagram aceita em vídeo de story. */
export const STORY_VIDEO_S = { min: 3, max: 60 } as const;
/** Dois stories do Ravi nunca saem colados. */
export const STORY_GAP_MS = 2 * HOUR;
/** Depois disto o post já não é novidade: melhor não publicar do que chegar atrasado. */
export const STORY_WAIT_MAX_MS = 20 * HOUR;
/** O avulso foi pedido pelo dono e não é novidade de um post: espera a casa abrir, mesmo depois da folga. */
const AVULSO_WAIT_MAX_MS = 72 * HOUR;
/** Ninguém recebe story de madrugada (minutos do dia em Brasília). */
const DAY_FROM = 7 * 60;
const DAY_TO = 22 * 60 + 30;

export type StoryInput = {
  /** Hora em que o post sai (ou saiu). */
  now: number;
  niche?: string | null;
  hours?: OpeningHours | null;
  /** Prazo do assunto do post, quando existe. */
  deadline?: number;
  /** Tudo o que está escrito no post: daqui saem "hoje", o dia da semana e a validade. */
  texto: string;
  format: string;
  /** Duração do vídeo, quando já se sabe. */
  segundos?: number;
  /** Stories recentes e os já marcados. */
  recentes: number[];
  /** Horas em que os posts da própria conta mais recebem curtidas e comentários (só com dado suficiente). */
  horasBoas?: number[];
  /** Story pedido sozinho, sem post junto: muda só o jeito de explicar. */
  avulso?: boolean;
};
export type StoryDecision = { quando: "agora" | "depois"; at: number; motivo: string } | { quando: "nao"; motivo: string };

const minuteOf = (at: number) => {
  const d = new Date(at + TZ_OFFSET);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const endOfDay = (at: number) => Math.floor((at + TZ_OFFSET) / (24 * HOUR)) * 24 * HOUR + 24 * HOUR - TZ_OFFSET - 1;

/** O texto só faz sentido no dia em que o post sai? */
const falaDeHoje = (texto: string) => /(^|[^\p{L}])(hoje|hj|agora)(?![\p{L}])/iu.test(texto);
const falaDeAmanha = (texto: string) => /(^|[^\p{L}])amanhã(?![\p{L}])/iu.test(texto);
const onlyToday = (texto: string) => falaDeHoje(texto) || weekdaysCited(texto).length > 0;

const decimal = (n: number) => String(Math.round(n));
export function videoProblem(segundos: number | undefined): string | null {
  if (segundos === undefined) return null;
  if (segundos > STORY_VIDEO_S.max) return `o vídeo tem ${decimal(segundos)} segundos, e story aceita até ${STORY_VIDEO_S.max}`;
  if (segundos < STORY_VIDEO_S.min) return `o vídeo é curto demais para story (menos de ${STORY_VIDEO_S.min} segundos)`;
  return null;
}

/** "Aberto até as 15h", "só hoje até as 22h": a hora escrita, no dia de `base`. null = não cita. */
export function horaEscrita(texto: string, base: number): number | null {
  const m = /(?<!\p{L})até\s+(?:(?:as|às)\s+)?(\d{1,2})(?:\s*h(?:oras?)?(?!\p{L})|[:h])(\d{2})?/iu.exec(texto);
  if (!m || Number(m[1]) > 23 || Number(m[2] ?? 0) > 59) return null;
  return endOfDay(base) + 1 - 24 * HOUR + Number(m[1]) * HOUR + Number(m[2] ?? 0) * MIN;
}

/** Publica agora, espera um horário melhor ou não publica, sempre com o motivo em uma frase simples. */
export function decideStory(i: StoryInput): StoryDecision {
  const oQue = i.avulso ? "o story" : "o post";
  const video = i.format === "reel" ? videoProblem(i.segundos) : null;
  if (video) return { quando: "nao", motivo: video };
  const validity = expiresAt(i.texto) ?? Infinity;
  const deadline = Math.min(i.deadline ?? Infinity, validity);
  if (deadline <= i.now) return { quando: "nao", motivo: `o prazo do que ${oQue} anuncia já acabou` };
  // No avulso, "Sexta é dia de smash" dito no sábado anuncia outro dia: não é recado de hoje.
  const dias = weekdaysCited(i.texto);
  const today = i.avulso ? falaDeHoje(i.texto) || dias.includes(weekdayOf(i.now)) : onlyToday(i.texto);
  const amanha = Boolean(i.avulso) && !today && falaDeAmanha(i.texto);
  // Quem lê "até as 15h" precisa de tempo para ir: sai pelo menos uma hora antes.
  const escrita = horaEscrita(i.texto, i.now);
  const chegar = escrita !== null && escrita > i.now ? Math.max(i.now, escrita - HOUR) : Infinity;
  const limit = Math.min(i.now + STORY_WAIT_MAX_MS, deadline, chegar, today || amanha ? endOfDay(i.now) : Infinity);
  const awake = (t: number) => minuteOf(t) >= DAY_FROM && minuteOf(t) <= DAY_TO;
  const free = (t: number) => t <= limit && awake(t) && i.recentes.every((r) => Math.abs(r - t) >= STORY_GAP_MS);
  const good = (t: number) => free(t) && fitsOpeningHours(t, i.hours);
  const urgent = today || amanha || chegar <= i.now || deadline <= i.now + 24 * HOUR;

  if (urgent && free(i.now))
    return { quando: "agora", at: i.now, motivo: today ? `${oQue} fala de hoje, então ${i.avulso ? "" : "o story "}precisa sair hoje` : amanha ? "o story fala de amanhã, então precisa sair hoje" : "o prazo está perto de acabar" };
  if (!urgent) {
    const windows = suggestSlots(i.niche, i.now, { count: 80, minLeadMin: -60, horizonDays: 1, hours: i.hours }).filter((s) => s.format === "stories");
    if (good(i.now)) {
      if (windows.some((w) => w.at >= i.now - HOUR && w.at <= i.now + 30 * MIN))
        return { quando: "agora", at: i.now, motivo: "este já é um bom horário para quem segue você ver stories" };
      if (i.horasBoas?.includes(Math.floor(minuteOf(i.now) / 60)))
        return { quando: "agora", at: i.now, motivo: "é nesta hora que seus posts costumam receber mais curtidas e comentários" };
    }
    const next = windows.find((w) => w.at > i.now && good(w.at));
    if (next) return { quando: "depois", at: next.at, motivo: i.avulso ? "é um bom horário para quem segue você ver stories" : "quem não viu o post na hora tem outra chance, em um bom horário para stories" };
    if (good(i.now)) return { quando: "agora", at: i.now, motivo: i.avulso ? "a casa está aberta e não tem outro story seu por perto" : "quem já segue você vê a novidade junto com o post" };
  }
  // Madrugada, casa fechada ou outro story recente: o primeiro horário que serve (urgente: nem precisa a casa estar aberta).
  const ok = urgent ? free : good;
  for (let t = Math.ceil(i.now / (30 * MIN)) * 30 * MIN; t <= limit; t += 30 * MIN)
    if (ok(t))
      return {
        quando: "depois",
        at: t,
        motivo: awake(i.now) ? "assim ele não sai colado em outro story nem com a casa fechada" : "de madrugada quase ninguém veria",
      };
  if (!i.avulso) return { quando: "nao", motivo: urgent ? "não sobrou um bom horário antes de o prazo acabar" : "não achei um bom horário enquanto o post ainda é novidade" };
  // O dono pediu este story: sempre existe uma hora para ele dar o OK.
  if (urgent) return { quando: "agora", at: i.now, motivo: "é o jeito de ele sair antes de o prazo acabar" };
  const longe = Math.min(i.now + AVULSO_WAIT_MAX_MS, deadline, chegar);
  for (let t = Math.ceil(i.now / (30 * MIN)) * 30 * MIN; t <= longe; t += 30 * MIN)
    if (awake(t) && fitsOpeningHours(t, i.hours) && i.recentes.every((r) => Math.abs(r - t) >= STORY_GAP_MS))
      return { quando: "depois", at: t, motivo: "é perto da hora em que a casa volta a abrir" };
  return { quando: "agora", at: i.now, motivo: "não achei um horário melhor nos próximos dias" };
}

/** Linha para o dono, na aprovação. */
export function storyLine(d: StoryDecision, now: number, extra?: string): string {
  if (d.quando === "nao") return `Este post não vai para os stories: ${d.motivo}.`;
  const quando = d.quando === "agora" ? "logo depois do post" : slotLabel(d.at, now);
  const base = `Vai também para os stories, ${quando}: ${d.motivo}.`;
  return extra ? `${base} ${extra}` : base;
}

/** Quando o story avulso sai, na prévia que espera o OK. `dono`: a hora que a pessoa pediu ("agora" = now). */
export function avulsoLine(d: StoryDecision, now: number, dono?: number): string {
  if (dono !== undefined) return dono <= now ? "Sai assim que você der o OK." : `Sai ${slotLabel(dono, now)}, como você pediu.`;
  if (d.quando === "nao") return `Do jeito que está, este story não pode sair: ${d.motivo}. Me diga o que mudar.`;
  return d.quando === "agora" ? `Sai assim que você der o OK: ${d.motivo}.` : `Sugiro ${slotLabel(d.at, now)}: ${d.motivo}.`;
}

/**
 * O texto só vale até quando? Story que fala de "hoje" (ou tem data de validade) não pode sair depois disso.
 * null = sem prazo.
 */
export function storyExpira(texto: string, base: number): number | null {
  const prazo = expiresAt(texto);
  const hora = horaEscrita(texto, base);
  const hoje = falaDeHoje(texto) ? (hora !== null && hora > base ? hora : endOfDay(base)) : falaDeAmanha(texto) ? endOfDay(base) : null;
  return prazo !== null && hoje !== null ? Math.min(prazo, hoje) : (prazo ?? hoje);
}

// ---------- arte ----------

/** Faixas que o próprio Instagram cobre (nome da conta em cima, resposta embaixo), com folga. */
export const STORY_SAFE = { top: 0.14, bottom: 0.8, side: 0.06 } as const;
/** Id da imagem do post dentro da arte do story. */
export const STORY_IMAGE_ID = "post";

/** As fontes do desenho não têm emoji. */
export const semEmoji = (t: string) => t.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "").replace(/\s+/g, " ").replace(/ ([.,!?…])/g, "$1").trim();

/** Primeira frase da legenda, para a foto que não tem nada escrito. Comprida demais: nada (nunca texto cortado). */
export function storyPhrase(caption: string, max = 90): string {
  const first = caption.trim().split(/\n/)[0]?.match(/^.*?[.!?…](?=\s|$)|^.*$/)?.[0]?.trim() ?? "";
  const clean = semEmoji(first);
  return clean.length >= 3 && clean.length <= max ? clean : "";
}

/** "Arrasta" é convite de carrossel: num story, arrastar sai dele. A capa vai sem esse aviso. null = já está sem. */
export function coverForStory(slide: Slide): Slide | null {
  const layers = slide.layers.filter((l) => !(l.kind === "texto" && (l.role === "arrasta" || /^\s*(arrasta|arraste)(?![\p{L}])/iu.test(l.text))));
  return layers.length === slide.layers.length ? null : { ...slide, layers };
}

/**
 * Arte 9:16 a partir do post já aprovado: a primeira imagem inteira, sem corte, no fundo e com as letras do próprio
 * post. Nada fica nas faixas que o Instagram cobre. O texto de baixo não diz "toque aqui": o story não tem link.
 */
export function storySlide(e: { slide?: Slide; aspect: Aspect; caption: string; marca?: string; imagens: number }): Slide {
  const arte = e.slide?.arte;
  const base = direcaoPadrao({ estilo: arte?.estilo ?? "revista", motivo: "-", cenas: [], semente: arte?.semente ?? 1 });
  const parId = arte?.par ?? base.fontes;
  const par = PAR_FONTES[parId];
  const paleta = paletaDe(arte?.estilo ?? "revista", arte?.cor ?? e.slide?.theme?.colors.primary ?? null);
  const texto = (text: string, f: Fonte, box: { y: number; h: number }, size: number, id: string) =>
    textLayer(
      text,
      {
        x: 0.5,
        y: box.y + box.h / 2,
        size,
        weight: f.peso,
        color: paleta.tinta,
        align: "center",
        maxWidth: 1 - 2 * STORY_SAFE.side - 0.04,
        bgColor: undefined,
        estilo: { familia: f.familia, peso: f.peso, ...(f.italico ? { italico: true } : {}), ...(f.tracking ? { tracking: f.tracking } : {}), linha: 1.12, ancora: "meio", h: box.h } satisfies TextoEstilo,
      },
      id,
    );

  const escrito = e.slide ? slideTexts(e.slide) : [];
  const phrase = escrito.some((t) => t.trim()) ? "" : storyPhrase(e.caption);
  const nome = e.marca?.trim().slice(0, 40) ?? "";
  // O nome da casa já está na imagem: não repete.
  const marca = nome && !escrito.some((t) => t.toLowerCase().includes(nome.toLowerCase())) ? nome : "";
  const [nameH, phraseH, lineH, gap] = [marca ? 0.03 : 0, phrase ? 0.09 : 0, 0.032, 0.016];
  const room = STORY_SAFE.bottom - STORY_SAFE.top - nameH - phraseH - lineH - gap * (1 + Number(nameH > 0) + Number(phraseH > 0));
  const ratio = ASPECTS[e.aspect].h / ASPECTS[e.aspect].w / (ASPECTS["9:16"].h / ASPECTS["9:16"].w);
  const w = Math.min(1 - 2 * STORY_SAFE.side, room / ratio);
  const h = w * ratio;
  let y = STORY_SAFE.top + (room - h) / 2;
  const layers: Slide["layers"] = [];
  if (marca) {
    layers.push(texto(marca, par.corpo, { y, h: nameH }, 0.036, "marca"));
    y += nameH + gap;
  }
  if (phrase) {
    layers.push(texto(phrase, par.titulo, { y, h: phraseH }, 0.07, "frase"));
    y += phraseH + gap;
  }
  layers.push(imageLayer(STORY_IMAGE_ID, { x: 0.5, y: y + h / 2, w, h, radius: 0.03 }, "imagem"));
  y += h + gap;
  layers.push(texto(e.imagens > 1 ? "Mais fotos no nosso perfil" : "Novo no nosso perfil", par.corpo, { y, h: lineH }, 0.04, "linha"));
  return { bg: paleta.fundo, arte: { estilo: arte?.estilo ?? "revista", par: parId, semente: arte?.semente ?? 1, ...(arte?.cor ? { cor: arte.cor } : {}) }, layers };
}

// ---------- publicação ----------

/** Story não leva legenda: a API não documenta o campo. */
export const storyPayload = (m: { imageUrl: string } | { videoUrl: string }) =>
  "videoUrl" in m ? { media_type: "STORIES", video_url: m.videoUrl } : { media_type: "STORIES", image_url: m.imageUrl };

export const STORY_MAX_TRIES = 4;
const CONTAINER_TTL_MS = 24 * HOUR;

/** A tentativa anterior deixou um envio pela metade: o que fazer sem publicar duas vezes. */
export function storyRecovery(status: string | undefined, creationAt: number, now: number): "feito" | "publicar" | "recriar" | "esperar" {
  if (status === "PUBLISHED") return "feito";
  if (status === "ERROR" || status === "EXPIRED") return "recriar";
  // Sem resposta clara só se recria depois que o envio antigo já não vale mais.
  if (now - creationAt > CONTAINER_TTL_MS) return "recriar";
  return status === "FINISHED" ? "publicar" : "esperar";
}

/** Duração de um MP4 a partir dos bytes do bloco `mvhd` (cabeçalho do vídeo). */
export function mvhdSeconds(bytes: Uint8Array): number | undefined {
  for (let i = 0; i + 32 <= bytes.length; i++) {
    if (bytes[i] !== 0x6d || bytes[i + 1] !== 0x76 || bytes[i + 2] !== 0x68 || bytes[i + 3] !== 0x64) continue;
    const view = new DataView(bytes.buffer, bytes.byteOffset + i + 4);
    const v1 = view.getUint8(0) === 1;
    if (v1 && view.byteLength < 32) return undefined;
    const scale = view.getUint32(v1 ? 20 : 12);
    const duration = v1 ? Number(view.getBigUint64(24)) : view.getUint32(16);
    return scale > 0 && duration > 0 ? duration / scale : undefined;
  }
  return undefined;
}

/** Motivo da falha em linguagem de dono, sem mandar mexer no post, que já está no ar. */
export function storyErrorText(raw: string): string {
  const m = raw.toLowerCase();
  if (/"code"\s*:\s*190\b|access token|session has expired/.test(m)) return "a conexão com o Instagram expirou. Reconecte em Ajustes";
  if (/"code"\s*:\s*(10|200|803)\b|permission/.test(m)) return "falta uma permissão do Instagram. Reconecte em Ajustes e aceite todas";
  if (/tempo esgotado|falha de rede|timeout|http 5\d\d|processando/.test(m)) return "o Instagram não respondeu a tempo";
  return "o Instagram não aceitou o story desta vez";
}
