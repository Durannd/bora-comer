// Render no servidor (Remotion no Vercel Sandbox): lógica pura compartilhada pela rota do Next
// (app/api/render), pelo Convex (convex/render.ts) e pelo Estúdio. Nada aqui faz I/O.
import type { CharacterConfig, CharacterLine, FaceKit, NarrationBlock, PortraitKey } from "./contracts/character";
import { buildReelTimeline, REEL_FPS, type ReelTimeline } from "./reel";
import type { Direcao } from "./direcao";
import type { LookId } from "./lookTypes";
import type { Aspect, Slide } from "./slides";
import { isPlaceholderPhone, corta } from "./text";

export type RenderKind = "reel" | "slides";

/** Corte do Reel como a composição (components/studio/reel) espera: `src` já é uma URL pública. */
export type ReelTakeInput = {
  src: string;
  kind: "image" | "video";
  start: number;
  end: number;
  overlay: string;
  /** Descrição da mídia: dica de onde está o produto (o PiP do personagem vai para o outro lado). */
  hint?: string;
};

/** Fala do roteiro do personagem com o áudio já resolvido para URL pública. */
export type ReelCharacterLine = CharacterLine & { audioUrl?: string };

/** Personagem no Reel: dados serializáveis (vão no inputProps do render no servidor). */
export type ReelCharacterInput = {
  name: string;
  /** Miniatura PNG do criador (URL): base do personagem 2D enquanto o palco 3D não está ligado. */
  thumbnailUrl?: string;
  /** Segunda miniatura (expressão "feliz") da mesma pose: o 2D alterna entre as duas para sorrir/piscar. */
  thumbnailAltUrl?: string;
  /** Config completa (o palco 3D da frente D desenha a partir dela). */
  config?: CharacterConfig;
  /** GLB/VRM próprio (estilo realista); null/ausente para os modelos do catálogo. */
  modelUrl?: string;
  /** "2d" força a miniatura animada (sem WebGL); padrão: 3D quando há config. */
  mode?: "3d" | "2d";
  /**
   * (D4) Retratos de estúdio (URLs; neutro obrigatório): quando existem, o Reel usa SEMPRE o 2D com eles
   * (navegador e servidor) — boca alterna neutro/falando pela voz, pisca, respira. Vencem o 3D e a miniatura.
   */
  portraits?: { neutro: string } & Partial<Record<Exclude<PortraitKey, "neutro">, string>>;
  /**
   * (D5) Kit de rosto com os recortes em URL: com ele (e os retratos), o Reel compõe neutro + parte de cima +
   * boca + piscar pela trilha de atuação e pelas cues da fala. Sem ele, o comportamento D4 acima.
   */
  faceKit?: FaceKit;
  lines: ReelCharacterLine[];
};

/**
 * Personagem que dá para desenhar: 3D (com config, fora do modo "2d") ou 2D com miniatura. Sem nenhum dos
 * dois, o Reel sai sem ele (legenda e CTA normais) — nunca uma letra no lugar do rosto.
 */
export function drawableCharacter(c: ReelCharacterInput | undefined): ReelCharacterInput | undefined {
  if (!c) return undefined;
  if (c.portraits?.neutro || c.thumbnailUrl) return c;
  return c.mode !== "2d" && c.config ? c : undefined;
}

export type ReelInputProps = {
  takes: ReelTakeInput[];
  hook: string;
  cta: string;
  handle?: string;
  /** Nome do negócio (cartão final). */
  brandName?: string;
  /** Cor da marca (#rrggbb); sem ela, a "Brasa" da paleta. */
  brandColor?: string;
  /** (S2) Fontes da Identidade da Casa (título e texto); sem elas, as do app. */
  brandFonts?: { heading: string; body: string };
  /** (S2) Logo da casa (URL pública) no selo do cartão final; sem ela, o monograma. */
  logoUrl?: string;
  /** Link do CTA (wa.me, iFood...): vira QR no cartão final. */
  ctaUrl?: string;
  character?: ReelCharacterInput;
  /** (V1) Narração contínua: lê a tela quando o personagem não fala. Só blocos com áudio. */
  narration?: ReelNarrationBlock[];
  /** (E2) Estilo visual do post (convex/lib/looks): gancho, acabamento e cartão final. Sem ele: Clássico. */
  look?: LookId;
  /** Direção de arte (convex/lib/direcao). Com ela, `look` não vale; sem ela, o desenho de sempre. */
  direcao?: Direcao;
};

/**
 * (V1) Bloco da narração no inputProps: URL do áudio + duração + texto (falado e o da tela). `takeIndex` é o
 * índice em `takes` DESTE inputProps. `startMs` é informativo (a composição recalcula pela mesma
 * reelTimeline, para preview, MP4 no navegador e servidor nunca divergirem).
 */
export type ReelNarrationBlock = Omit<NarrationBlock, "audioStorageId"> & { audioUrl: string; audioMs: number; startMs?: number };

export type ReelExtras = Pick<ReelInputProps, "brandName" | "brandColor" | "brandFonts" | "logoUrl" | "ctaUrl" | "character" | "narration" | "look" | "direcao">;

/** Uma mídia da biblioteca resolvida para URL (fundo do slide ou foto sobreposta). */
export type SlideMediaInput = { url: string | null; kind: "image" | "video" };
export type SlideInputProps = { slide: Slide; aspect: Aspect; media: Record<string, SlideMediaInput> };
export type SlidesInputProps = { aspect: Aspect; slides: Slide[]; media: Record<string, SlideMediaInput> };

type TakeWithUrl = { url: string | null; kind: "image" | "video"; start: number; end: number; overlay: string; hint?: string };

/**
 * Props do Reel a partir do post — a MESMA montagem do preview/render no navegador (cortes sem URL
 * ficam de fora). O Estúdio (use-reel-render) e o servidor usam esta função. `extras` (marca, link do
 * CTA, personagem) só entra quando existe, para o inputProps continuar enxuto.
 */
export function reelInputProps(
  post: { takes: TakeWithUrl[]; hook: string; cta: { text: string } },
  handle?: string | null,
  extras: ReelExtras = {},
): ReelInputProps {
  // Índice no post → índice no inputProps (cortes sem URL saem e os seguintes sobem).
  const indexMap = new Map<number, number>();
  post.takes.forEach((t, i) => {
    if (t.url) indexMap.set(i, indexMap.size);
  });
  const takes = post.takes
    .filter((t): t is TakeWithUrl & { url: string } => Boolean(t.url))
    .map(({ url, kind, start, end, overlay, hint }) => ({ src: url, kind, start, end, overlay, ...(hint ? { hint: corta(hint, 200) } : {}) }));
  const clean = Object.fromEntries(Object.entries(extras).filter(([, value]) => value !== undefined && value !== "")) as ReelExtras;
  // Corte sem endereço sai do vídeo: a cena dele sai da direção junto.
  if (clean.direcao && indexMap.size < post.takes.length) {
    const cenas = clean.direcao.cenas.filter((_, i) => indexMap.has(i));
    if (cenas.length) clean.direcao = { ...clean.direcao, cenas };
    else delete clean.direcao;
  }
  // Personagem sem nenhuma fala não entra (nada a desenhar).
  if (clean.character && !clean.character.lines.length) delete clean.character;
  if (clean.narration) {
    const narration = clean.narration.flatMap((b) => {
      if (!b.audioUrl || !(b.audioMs > 0)) return [];
      if (b.slot !== "corte") return [b];
      const ti = b.takeIndex === undefined ? undefined : indexMap.get(b.takeIndex);
      return ti === undefined ? [] : [{ ...b, takeIndex: ti }];
    });
    if (narration.length) clean.narration = narration;
    else delete clean.narration;
  }
  const props: ReelInputProps = { takes, hook: post.hook, cta: post.cta.text, ...(handle ? { handle } : {}), ...clean };
  if (props.narration) {
    // Início de cada bloco (informativo) pela MESMA linha do tempo da composição; bloco que não toca sai.
    const tl = reelTimelineOf(props);
    const start = new Map(tl.narration.map((w) => [w.blockIndex, Math.round((w.from / REEL_FPS) * 1000)]));
    const playing = props.narration.flatMap((b, i) => (start.has(i) ? [{ ...b, startMs: start.get(i)! }] : []));
    if (playing.length) props.narration = playing;
    else delete props.narration;
  }
  return props;
}

/** Linha do tempo de um inputProps do Reel (a composição, o Player, o MP4 e a rota usam esta). */
export function reelTimelineOf(props: Pick<ReelInputProps, "takes" | "cta" | "hook" | "character" | "narration">, fps = REEL_FPS): ReelTimeline {
  return buildReelTimeline({ takes: props.takes, cta: props.cta, hook: props.hook, lines: drawableCharacter(props.character)?.lines, narration: props.narration }, fps);
}

/** Link do CTA a partir dos canais do negócio (vira QR no cartão final do Reel). */
export function ctaLink(channel: string, ctas: { whatsapp?: string; ifood?: string; instagram?: string }): string | undefined {
  const c = channel.toLowerCase();
  // Número de exemplo (seed/demo) não vira QR: levaria a um WhatsApp que não existe.
  if (c.includes("whats") && ctas.whatsapp && !isPlaceholderPhone(ctas.whatsapp)) {
    const digits = ctas.whatsapp.replace(/\D/g, "");
    if (digits.length >= 10) return `https://wa.me/${digits.length <= 11 ? `55${digits}` : digits}`;
  }
  if (c.includes("ifood") && ctas.ifood && /^https?:\/\//.test(ctas.ifood)) return ctas.ifood;
  return undefined;
}

/** Ids de mídia que um conjunto de slides precisa (fundo + fotos sobrepostas), sem repetição. */
export function slidesMediaIds(slides: Slide[]): string[] {
  const ids = new Set<string>();
  for (const s of slides) {
    if (s.mediaId) ids.add(s.mediaId);
    for (const l of s.layers) if (l.kind === "imagem") ids.add(l.mediaId);
  }
  return [...ids];
}

/** O que cada still do carrossel recebe: o slide + só as mídias que ele usa. */
export function slideStillProps(input: SlidesInputProps): SlideInputProps[] {
  return input.slides.map((slide) => {
    const media: Record<string, SlideMediaInput> = {};
    for (const id of slidesMediaIds([slide])) if (input.media[id]) media[id] = input.media[id];
    return { slide, aspect: input.aspect, media };
  });
}

// ---------- id do job (sandbox + comando) ----------

export type RenderJob = { sandboxId: string; cmdId: string };

const toB64Url = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64Url = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));

/** Id opaco do render detached: o GET /api/render/[id] volta a achar o sandbox e o comando. */
export function encodeJobId(job: RenderJob): string {
  return toB64Url(JSON.stringify([job.sandboxId, job.cmdId]));
}

export function decodeJobId(id: string): RenderJob | null {
  if (!/^[A-Za-z0-9_-]{4,400}$/.test(id)) return null;
  try {
    const raw: unknown = JSON.parse(fromB64Url(id));
    if (!Array.isArray(raw) || raw.length !== 2) return null;
    const [sandboxId, cmdId] = raw;
    const ok = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(v);
    return ok(sandboxId) && ok(cmdId) ? { sandboxId, cmdId } : null;
  } catch {
    return null;
  }
}

// ---------- progresso ----------

/** Estado devolvido pelo GET /api/render/[id] (independente do formato do @remotion/vercel). */
export type JobStatus =
  | { status: "renderizando"; progress: number }
  | { status: "pronto"; progress: 1; url: string; size: number }
  | { status: "erro"; error: string };

/** Traduz o RenderProgress do @remotion/vercel (done/error/expired/etapas) para o nosso estado. */
export function jobStatusFromProgress(p: { stage: string; overallProgress?: number; url?: string; size?: number; message?: string }): JobStatus {
  if (p.stage === "done") {
    if (!p.url) return { status: "erro", error: "O vídeo terminou, mas sem o link do arquivo. Tente gerar de novo." };
    return { status: "pronto", progress: 1, url: p.url, size: p.size ?? 0 };
  }
  if (p.stage === "error") return { status: "erro", error: corta(p.message || "Não consegui gerar o vídeo. Tente de novo.", 300) };
  if (p.stage === "expired") return { status: "erro", error: "A geração do vídeo demorou demais e parou. Tente de novo." };
  return { status: "renderizando", progress: Math.min(0.99, Math.max(0, p.overallProgress ?? 0)) };
}

// ---------- máquina de estados do render no servidor (campo posts.serverRender) ----------

export type ServerRenderStatus = "fila" | "renderizando" | "pronto" | "erro";
export type ServerRender = {
  kind: RenderKind;
  status: ServerRenderStatus;
  jobId?: string;
  error?: string;
  progress?: number;
  /** Tentativas já iniciadas (1 = primeira). Uma retentativa automática. */
  attempts: number;
  startedAt: number;
  finishedAt?: number;
};

export const MAX_ATTEMPTS = 2;
export const POLL_INTERVAL_MS = 10_000;
/** Perto do fim consulta mais vezes: o dono está esperando o vídeo sair. */
export const pollDelay = (progress = 0) => (progress >= 0.5 ? 4_000 : POLL_INTERVAL_MS);
/** Teto de espera do Reel (polling) e de uma tentativa travada em "fila"/"renderizando". */
export const RENDER_TIMEOUT_MS = 10 * 60_000;

/** Já tem render andando para este post (não dispara outro por cima)? */
export function renderInFlight(current: ServerRender | undefined, now: number): boolean {
  return Boolean(current && (current.status === "fila" || current.status === "renderizando") && now - current.startedAt < RENDER_TIMEOUT_MS + 2 * 60_000);
}

/** Nova tentativa: a primeira zera o contador; retentativa soma 1. */
export function startAttempt(kind: RenderKind, now: number, previous?: ServerRender, retry = false): ServerRender {
  return { kind, status: "fila", attempts: retry && previous ? previous.attempts + 1 : 1, startedAt: now };
}

/** Falhou: tenta de novo uma vez; depois fica em "erro" com o motivo (o fluxo cai no link /previa). */
export function afterFailure(current: ServerRender, error: string, now: number): { next: ServerRender; retry: boolean } {
  const retry = current.attempts < MAX_ATTEMPTS;
  return {
    next: { ...current, status: retry ? "fila" : "erro", error: corta(error, 300), jobId: undefined, ...(retry ? {} : { finishedAt: now }) },
    retry,
  };
}

/** Próximo passo do polling do Reel a partir do que o GET devolveu. */
export function pollStep(job: JobStatus, startedAt: number, now: number): "pronto" | "falhou" | "esperar" | "estourou" {
  if (job.status === "pronto") return "pronto";
  if (job.status === "erro") return "falhou";
  return now - startedAt > RENDER_TIMEOUT_MS ? "estourou" : "esperar";
}

/** Endereço e segredo da rota de render (Convex → Vercel). Sem os dois, o fluxo cai no link /previa. */
export function renderEndpoint(env: { RENDER_API_URL?: string; APP_URL?: string; SITE_URL?: string; RENDER_SECRET?: string }): { url: string; secret: string } | null {
  const secret = env.RENDER_SECRET?.trim();
  const base = (env.RENDER_API_URL || (env.APP_URL || env.SITE_URL ? `${(env.APP_URL || env.SITE_URL)!.replace(/\/+$/, "")}/api/render` : "")).trim();
  if (!secret || !/^https?:\/\//.test(base)) return null;
  return { url: base.replace(/\/+$/, ""), secret };
}

/** Áudio do MP4 do servidor (kbps). */
export const REEL_AUDIO_KBPS = 128;
/** Alvo de tamanho: o WhatsApp aceita vídeo até 16 MB (sobra margem para o contêiner). */
export const REEL_TARGET_BYTES = 13 * 1024 * 1024;

/**
 * Bitrate de vídeo do Reel no servidor para caber no WhatsApp: (alvo − áudio) / duração, com teto de
 * 6 Mbps (Reel curto não precisa de mais) e piso de 1,2 Mbps (abaixo disso 1080x1920 borra demais).
 */
export function reelVideoBitrate(seconds: number): `${number}k` {
  const s = Math.max(1, seconds);
  const kbps = Math.floor((REEL_TARGET_BYTES * 8) / 1000 / s) - REEL_AUDIO_KBPS;
  return `${Math.min(6000, Math.max(1200, kbps))}k` as const;
}
