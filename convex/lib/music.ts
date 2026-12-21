// Música nos Reels pela Instagram Audio API oficial (lógica pura, testada em tests/music.test.ts).
//
// Fatos da documentação da Meta (Content Publishing > Audio API, nov/2026):
// - Funciona com o Login Unificado (o que os donos usam no Ravi) e com o Facebook Login, em graph.facebook.com.
//   Permissões: instagram_basic + instagram_content_publish. Não funciona com o Instagram Login antigo.
//   A doc pede Página ligada, mas a busca respondeu em 21/12/2026 com o Login Unificado de duas contas.
// - Busca: GET /ig_audio?audio_type=music|original_sound&user_id=<ig-user-id>[&search_query=…]. Sem
//   search_query, devolve as músicas EM ALTA. Item: audio_id, title, display_artist, duration_in_ms,
//   audio_type, download_url (prévia temporária, ~1,5 dia, pode vir null), on_platform_audio_preview_link,
//   cover_artwork_thumbnail_uri, is_ads_eligible. Também existe GET /{ig-audio-id}.
// - Publicação: POST /{ig-user-id}/media com media_type=REELS e
//   audio_configuration={"audio_id","audio_volume":1-100,"video_volume":1-100}. Um volume só para o vídeo
//   inteiro (sem ducking), sem ponto de início: a música começa no trecho padrão do Instagram. Por isso o
//   ajuste dos cortes à batida é "melhor esforço" (docs/musica-instagram.md).
// - Stories não aparecem na doc: música só em Reel.

import { corta } from "./text";
import type { CharacterLine, NarrationBlock } from "./contracts/character";
import { buildReelTimeline } from "./reel";

export type Mood = "animada" | "calma" | "emotiva";
export const MOODS: readonly Mood[] = ["animada", "calma", "emotiva"];
export const MOOD_LABEL: Record<Mood, string> = { animada: "animada", calma: "calma", emotiva: "emotiva" };

/** Faixa como guardamos no post (posts.audio.ig / posts.audio.options). */
export type IgTrack = {
  audioId: string;
  title: string;
  artist: string;
  durationMs?: number;
  coverUrl?: string;
  /** download_url: prévia temporária (~1,5 dia). */
  previewUrl?: string;
  /** on_platform_audio_preview_link: ouvir no Instagram quando a prévia expirou ou veio null. */
  permalink?: string;
  trending: boolean;
  mood: Mood;
  bpm?: number;
  /** Sem letra (pelo Gemini ouvindo a prévia ou pela heurística do título). */
  instrumental?: boolean;
};

/** Candidato vindo da busca: a faixa + de onde veio (em alta ou qual busca) + se é som original. */
export type Candidate = IgTrack & { originalSound: boolean; adsEligible?: boolean; fromQuery?: string };

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const posNum = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);
const httpsUrl = (v: unknown) => {
  const s = str(v);
  return /^https:\/\//.test(s) ? s : undefined;
};

/** Lê a resposta do /ig_audio (ou o objeto de GET /{ig-audio-id}) sem confiar no formato. */
export function parseIgAudio(res: unknown, opts: { trending: boolean; mood: Mood; fromQuery?: string }): Candidate[] {
  const body = res as { audio?: unknown; data?: unknown } | null;
  const list = Array.isArray(body?.audio) ? body.audio : Array.isArray(body?.data) ? body.data : body && "audio_id" in (body as object) ? [body] : [];
  const out: Candidate[] = [];
  for (const raw of list as Array<Record<string, unknown>>) {
    const audioId = str(raw?.audio_id ?? raw?.id);
    const title = str(raw?.title);
    if (!audioId || !title) continue;
    out.push({
      audioId,
      title: corta(title, 120),
      artist: corta(str(raw.display_artist) || "Artista não informado", 120),
      durationMs: posNum(raw.duration_in_ms),
      coverUrl: httpsUrl(raw.cover_artwork_thumbnail_uri),
      previewUrl: httpsUrl(raw.download_url),
      permalink: httpsUrl(raw.on_platform_audio_preview_link),
      trending: opts.trending,
      mood: opts.mood,
      originalSound: str(raw.audio_type).toLowerCase() === "original_sound",
      adsEligible: typeof raw.is_ads_eligible === "boolean" ? raw.is_ads_eligible : undefined,
      ...(opts.fromQuery ? { fromQuery: opts.fromQuery } : {}),
    });
  }
  return out;
}

// ---------- Clima e buscas ----------

export type MusicContext = {
  objective?: "alcance" | "engajamento" | "venda";
  /** Etapa da nutrição (descoberta, educacao, prova_social, oferta) ou origem do post. */
  etapa?: string;
  niche?: string;
  look?: string;
  format?: string;
  /** Texto do post (gancho, cortes, título): pega "bastidor", "depoimento", "promoção"… */
  text?: string;
  /** Duração do Reel em ms (a música precisa cobrir). */
  reelMs?: number;
  /** O personagem (ou a narração) fala no Reel: música baixa e, de preferência, sem letra. */
  hasVoice?: boolean;
};

const norm = (s: string | undefined) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

/**
 * Clima pelo objetivo e pelo conteúdo: oferta/alcance → animada; bastidor/educativo → calma;
 * prova social (depoimento, avaliação) → emotiva. O conteúdo vence o objetivo quando é explícito.
 */
export function moodFor(c: MusicContext): Mood {
  const t = norm(`${c.text ?? ""}`);
  const etapa = norm(c.etapa);
  if (etapa === "prova_social" || /\b(depoimento|avaliac|cliente (disse|falou)|5 estrelas|historia|homenagem|obrigad)/.test(t)) return "emotiva";
  if (etapa === "educacao" || /\b(bastidor|como (a gente )?(faz|prepara)|passo a passo|receita|dica|processo|preparo)/.test(t)) return "calma";
  if (etapa === "oferta" || etapa === "descoberta" || c.objective === "venda" || c.objective === "alcance") return "animada";
  if (/\b(promo|oferta|desconto|combo|lancamento|novidade|sextou)/.test(t)) return "animada";
  return "calma";
}

/** Gêneros por tipo de negócio e clima (o que a busca do Instagram entende bem). */
export function genresFor(niche: string | undefined, mood: Mood, look?: string): string[] {
  const n = norm(niche);
  const out: string[] = [];
  if (/hamburg|burger|lanch|pizz|smash|churras|espetinho|food truck/.test(n))
    out.push(...(mood === "animada" ? ["hip hop beat", "funk"] : mood === "calma" ? ["chill beat", "lofi"] : ["soul"]));
  else if (/\bcafe|cafeteria|padaria|confeitaria|doceria|bolo|livraria/.test(n))
    out.push(...(mood === "animada" ? ["bossa nova", "indie pop"] : mood === "calma" ? ["lofi", "acoustic"] : ["piano"]));
  else if (/\bbar\b|bares|boteco|pub|choperia|cervejaria|samba|pagode/.test(n))
    out.push(...(mood === "animada" ? ["samba", "pagode"] : mood === "calma" ? ["bossa nova", "mpb"] : ["mpb"]));
  else if (/sushi|japones|bistro|vinho|trattoria|cantina/.test(n))
    out.push(...(mood === "animada" ? ["house", "pop"] : mood === "calma" ? ["jazz", "lofi"] : ["piano"]));
  else if (/academia|crossfit|fitness|esporte/.test(n)) out.push(...(mood === "calma" ? ["chill"] : ["workout", "electronic"]));
  else if (/salao|barbearia|estetica|beleza|moda|loja|boutique/.test(n)) out.push(...(mood === "animada" ? ["pop", "funk"] : mood === "calma" ? ["chill", "r&b"] : ["piano"]));
  // Estilo visual também puxa a trilha: pôster/colagem → indie; revista → jazz; lousa → acústico.
  const l = norm(look);
  if (l === "risografia" || l === "colagem") out.push("indie");
  else if (l === "editorial") out.push("jazz");
  else if (l === "quadro" || l === "rabisco") out.push("acoustic");
  if (!out.length) out.push(mood === "animada" ? "pop" : mood === "calma" ? "lofi" : "piano");
  return out;
}

/** Palavra do clima na busca (combina com o gênero: "funk animada" não ajuda; "upbeat"/"chill" sim). */
const MOOD_QUERY: Record<Mood, string> = { animada: "upbeat", calma: "chill", emotiva: "emotional" };

/**
 * Buscas: a primeira é a de "em alta" (sem query, `null`); depois 2 a 3 buscas por gênero/clima.
 * Com fala por cima, a busca pede instrumental.
 */
export function searchQueries(c: MusicContext, moodIn?: Mood): Array<{ query: string | null; mood: Mood }> {
  const mood = moodIn ?? moodFor(c);
  const genres = genresFor(c.niche, mood, c.look);
  const qs: string[] = [];
  const add = (q: string) => {
    const k = q.trim().toLowerCase();
    if (k && !qs.includes(k)) qs.push(k);
  };
  add(c.hasVoice ? `${genres[0]} instrumental` : genres[0]);
  if (genres[1]) add(genres[1]);
  add(`${MOOD_QUERY[mood]} ${genres[genres.length > 2 ? 2 : 0]}`);
  return [{ query: null, mood }, ...qs.slice(0, 3).map((query) => ({ query, mood }))];
}

// ---------- Pontuação ----------

const WORDS: Record<Mood, RegExp> = {
  animada: /\b(party|dance|upbeat|happy|energy|funk|hype|fiesta|summer|baile|pop|beat|groove|samba|pagode|workout|vibe)\b/,
  calma: /\b(chill|lofi|lo-fi|calm|relax|soft|acoustic|coffee|morning|jazz|bossa|ambient|sunday|slow|piano)\b/,
  emotiva: /\b(emotional|piano|love|heart|memories|cinematic|inspir|hope|strings|ballad|saudade|amor|orchestral)\b/,
};
const INSTRUMENTAL_RE = /\b(instrumental|lofi|lo-fi|beat|beats|piano|acoustic guitar|ambient|type beat|karaoke|background|underscore|orchestral|strings|cinematic)\b/;
const VOCAL_RE = /\b(feat\.?|ft\.?|vocal|acapella|a cappella|sped up|remix|mc\b)/;

/** Sem letra pelo título/artista (quando ninguém ouviu a prévia). undefined = não dá para saber. */
export function looksInstrumental(t: Pick<IgTrack, "title" | "artist">): boolean | undefined {
  const s = norm(`${t.title} ${t.artist}`);
  if (INSTRUMENTAL_RE.test(s)) return true;
  if (VOCAL_RE.test(s)) return false;
  return undefined;
}

export function moodOfTrack(t: Pick<IgTrack, "title" | "artist" | "mood">): Mood {
  const s = norm(`${t.title} ${t.artist}`);
  for (const m of MOODS) if (WORDS[m].test(s)) return m;
  return t.mood;
}

export type Scored = { track: Candidate; score: number; why: string[] };

/**
 * Nota de um candidato. Em alta ganha bônus; precisa cobrir a duração do Reel; clima certo; com fala por
 * cima, instrumental ganha e música com voz perde. Som original (de outro perfil) vem depois de música.
 */
export function scoreCandidate(t: Candidate, c: MusicContext & { mood: Mood }): Scored {
  let score = 0;
  const why: string[] = [];
  if (t.trending) {
    score += 3;
    why.push("em alta");
  }
  if (t.durationMs && c.reelMs) {
    if (t.durationMs >= c.reelMs) score += 2;
    else {
      score -= 4;
      why.push("curta demais");
    }
  }
  const words = norm(`${t.title} ${t.artist}`);
  if (WORDS[c.mood].test(words)) {
    score += 2;
    why.push(`clima ${c.mood}`);
  } else if (t.mood === c.mood && t.fromQuery) score += 1;
  else if (MOODS.some((m) => m !== c.mood && WORDS[m].test(words))) score -= 1;
  if (c.hasVoice) {
    const inst = t.instrumental ?? looksInstrumental(t);
    if (inst === true) {
      score += 2;
      why.push("sem letra");
    } else if (inst === false) score -= 2;
  }
  if (t.originalSound) score -= 2;
  if (t.adsEligible === false) score -= 0.5;
  if (t.previewUrl) score += 0.5;
  return { track: t, score: Math.round(score * 10) / 10, why };
}

/** Junta candidatos repetidos (o mesmo audio_id em alta e numa busca conta como em alta). */
export function dedupe(cands: Candidate[]): Candidate[] {
  const by = new Map<string, Candidate>();
  for (const c of cands) {
    const prev = by.get(c.audioId);
    if (!prev) by.set(c.audioId, c);
    else by.set(c.audioId, { ...prev, ...c, trending: prev.trending || c.trending, previewUrl: c.previewUrl ?? prev.previewUrl });
  }
  return [...by.values()];
}

/**
 * As 3 opções: as melhores notas, sem repetir artista, e pelo menos uma em alta quando existir uma
 * que não seja ruim (o dono pediu preferência pelas que estão em alta).
 */
export function pickOptions(cands: Candidate[], c: MusicContext & { mood: Mood }, n = 3): Scored[] {
  const ranked = dedupe(cands)
    .map((t) => scoreCandidate(t, c))
    .sort((a, b) => b.score - a.score || Number(b.track.trending) - Number(a.track.trending) || a.track.title.localeCompare(b.track.title));
  const out: Scored[] = [];
  const artists = new Set<string>();
  for (const s of ranked) {
    if (out.length >= n) break;
    const a = norm(s.track.artist);
    if (artists.has(a) && ranked.length > n) continue;
    artists.add(a);
    out.push(s);
  }
  for (const s of ranked) if (out.length < n && !out.includes(s)) out.push(s);
  if (!out.some((s) => s.track.trending)) {
    const hot = ranked.find((s) => s.track.trending && s.score >= 0);
    if (hot && out.length) out[out.length - 1] = hot;
  }
  return out;
}

/** Título ou artista que uma loja não quer no próprio post. O dono ainda acha essas músicas pela busca. */
const IMPROPRIO_RE =
  /\b(parodias?|bolso\w*|lula\w*|petista|politic\w*|eleic\w*|proibidao|explicit|putari\w*|put[ao]s?|safad\w*|buceta|caralho|porra|foder|fod\w+|piroca|maconha|sex|sexo|fuck\w*|bitch\w*|nigg\w*|kill\w*)\b/;
export const tituloImproprio = (t: Pick<IgTrack, "title" | "artist">) => IMPROPRIO_RE.test(norm(`${t.title} ${t.artist}`));

/**
 * A primeira opção entra no post sem ninguém escolher, então precisa ter sido ouvida e estar limpa, ou não ter
 * letra. Se nenhuma das três servir, a melhor instrumental da busca assume a frente. Sem nenhuma, não há escolha.
 */
export function escolhaSegura(
  picked: Scored[],
  todas: Candidate[],
  limpas: ReadonlySet<string>,
  pesadas: ReadonlySet<string>,
  c: MusicContext & { mood: Mood },
): Scored[] {
  const segura = (t: Candidate) => limpas.has(t.audioId) || (t.instrumental ?? looksInstrumental(t)) === true;
  const primeira =
    picked.find((s) => segura(s.track)) ??
    dedupe(todas)
      .filter((t) => !pesadas.has(t.audioId) && !t.originalSound && segura(t))
      .map((t) => scoreCandidate(t, c))
      .sort((a, b) => b.score - a.score)[0];
  if (!primeira) return [];
  return [primeira, ...picked.filter((s) => s.track.audioId !== primeira.track.audioId)].slice(0, 3);
}

/** Motivo em uma frase (vai para o post e para a prévia). Sem jargão e sem travessão. */
export function musicReason(top: Scored, c: MusicContext & { mood: Mood }): string {
  const parts = [`Clima ${MOOD_LABEL[c.mood]} para ${c.mood === "animada" ? "chamar atenção" : c.mood === "calma" ? "um post de bastidor ou dica" : "contar uma história"}`];
  if (top.track.trending) parts.push("está em alta no Instagram");
  if (c.hasVoice) parts.push(top.why.includes("sem letra") ? "não tem letra e fica baixinha enquanto o personagem fala" : "fica baixinha enquanto o personagem fala");
  return `${parts.join(", ")}.`;
}

/** Para "põe uma mais animada": a opção guardada com o clima pedido (ou null para buscar de novo). */
export function optionWithMood(options: IgTrack[], current: string | undefined, mood: Mood): number {
  return options.findIndex((o) => o.audioId !== current && moodOfTrack(o) === mood);
}

// ---------- Volume ----------

export type Volumes = { audio_volume: number; video_volume: number };

/**
 * Volume único para o vídeo todo (a API não faz ducking). Com fala: música em 35 e o vídeo (a voz) em 100.
 * Sem fala: música em 80 e o som original do vídeo baixo (25), só de ambiente.
 */
export function volumesFor(hasVoice: boolean): Volumes {
  return hasVoice ? { audio_volume: 35, video_volume: 100 } : { audio_volume: 80, video_volume: 25 };
}

/** Campo audio_configuration do POST /{ig-user-id}/media (string JSON, como a Graph API espera). */
export function audioConfiguration(audioId: string, hasVoice: boolean): string {
  return JSON.stringify({ audio_id: audioId, ...volumesFor(hasVoice) });
}

/** Há voz no Reel? Falas do personagem com texto ou blocos de narração com áudio. */
export function reelHasVoice(script: { lines?: Array<{ text: string }>; narration?: Array<{ audioMs?: number; audioStorageId?: unknown }> } | undefined): boolean {
  if (!script) return false;
  if ((script.lines ?? []).some((l) => l.text.trim())) return true;
  return (script.narration ?? []).some((b) => (b.audioMs ?? 0) > 0 || Boolean(b.audioStorageId));
}

/** Música escolhida e ativa no post (null = sem música, ou nada escolhido). */
export function activeTrack(audio: { ig?: IgTrack; off?: boolean } | undefined): IgTrack | null {
  if (!audio || audio.off || !audio.ig?.audioId) return null;
  return audio.ig;
}

// ---------- Ritmo ----------

/** BPM provável quando ninguém ouviu a prévia: pelo gênero no título e, depois, pelo clima. */
export function heuristicBpm(t: Pick<IgTrack, "title" | "artist" | "mood">): number {
  const s = norm(`${t.title} ${t.artist}`);
  if (/\bfunk|baile/.test(s)) return 130;
  if (/\b(house|dance|edm|workout|electronic)/.test(s)) return 124;
  if (/\b(samba|pagode)/.test(s)) return 100;
  if (/\b(lofi|lo-fi|chill)/.test(s)) return 80;
  if (/\b(bossa|jazz)/.test(s)) return 90;
  if (/\b(piano|ballad|emotional|cinematic)/.test(s)) return 72;
  return t.mood === "animada" ? 120 : t.mood === "calma" ? 85 : 72;
}

/** BPM aceito (o modelo às vezes devolve o dobro ou a metade): traz para 60..180. */
export function sanitizeBpm(bpm: unknown): number | undefined {
  let b = typeof bpm === "number" && Number.isFinite(bpm) ? bpm : NaN;
  if (!(b > 0)) return undefined;
  while (b > 180) b /= 2;
  while (b < 60) b *= 2;
  return Math.round(b);
}

/** Passo do corte: 2 batidas (≥ 0,8 s) ou 4 batidas em música rápida, para o corte não virar pisca-pisca. */
export function cutStepSec(bpm: number): number {
  const beat = 60 / bpm;
  let step = beat * 2;
  if (step < 0.8) step = beat * 4;
  return step;
}

export type BeatTake = { kind: "image" | "video"; start: number; end: number; durationSec?: number; locked?: boolean };

const PHOTO_MIN = 1.2;
const PHOTO_MAX = 4;
const VIDEO_MIN = 0.8;
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Ajusta os cortes para o FIM de cada um cair numa batida (a partir do começo do vídeo). Cortes com fala
 * (gancho com o personagem, PiP, narração) ficam como estão: a linha do tempo estica esses cortes pela fala.
 * Foto fica entre 1,2 e 4 s; vídeo entre 0,8 s e o que a cena tem. Melhor esforço: a música do Instagram
 * começa no trecho padrão dela, então a grade é a do vídeo.
 */
export function snapTakesToBeat<T extends BeatTake>(takes: T[], bpm: number): T[] {
  const step = cutStepSec(bpm);
  let cursor = 0;
  return takes.map((t) => {
    const dur = Math.max(VIDEO_MIN, t.end - t.start);
    if (t.locked) {
      cursor += dur;
      return t;
    }
    const min = t.kind === "image" ? PHOTO_MIN : VIDEO_MIN;
    const max = t.kind === "image" ? PHOTO_MAX : Math.max(VIDEO_MIN, (t.durationSec ?? t.end + 2 * step) - t.start);
    const target = (k: number) => k * step - cursor;
    // Ponto da grade mais perto do fim natural do corte, dentro dos limites.
    let k = Math.round((cursor + dur) / step);
    let d = target(k);
    if (d < min) {
      while (target(k) < min) k++;
      d = target(k);
    }
    if (d > max) {
      while (k > 0 && target(k) > max) k--;
      d = target(k);
    }
    if (d < min || d > max) {
      cursor += dur;
      return t;
    }
    cursor += d;
    return { ...t, end: round2(t.start + d) };
  });
}

/** Índices dos cortes com fala (não mexer): gancho com personagem → corte 0; PiP e narração pelo takeIndex. */
export function voicedTakes(script: {
  lines?: Array<{ slot: string; text: string; takeIndex?: number }>;
  narration?: Array<{ slot: string; takeIndex?: number; audioMs?: number }>;
} | undefined): Set<number> {
  const out = new Set<number>();
  for (const l of script?.lines ?? []) {
    if (!l.text.trim()) continue;
    if (l.slot === "gancho") out.add(0);
    else if (l.slot === "pip") out.add(l.takeIndex ?? 1);
  }
  for (const b of script?.narration ?? []) {
    if (b.slot === "gancho") out.add(0);
    else if (b.slot === "corte" && b.takeIndex !== undefined) out.add(b.takeIndex);
  }
  return out;
}

/**
 * Ajuste à batida que não custa nenhuma fala: encurtar o Reel diminui o teto de 35% do personagem e a linha
 * do tempo poderia tirar um PiP ou a fala do CTA. Monta a linha do tempo antes e depois (a MESMA do preview e
 * do render) e só devolve os cortes novos se gancho, PiPs, fala do CTA e narração continuarem iguais.
 */
export function beatSnapKeepingVoice<T extends BeatTake & { overlay: string }>(
  takes: T[],
  bpm: number,
  reel: { hook: string; cta: string; lines?: CharacterLine[]; narration?: Array<Pick<NarrationBlock, "slot" | "takeIndex" | "source"> & { audioMs?: number }> },
): T[] | null {
  const snapped = snapTakesToBeat(takes, bpm);
  if (snapped.every((t, i) => t.end === takes[i].end)) return null;
  const shape = (ts: T[]) => {
    const tl = buildReelTimeline({ takes: ts.map((t) => ({ start: t.start, end: t.end, overlay: t.overlay, kind: t.kind })), ...reel });
    return `${tl.items.length}|${Boolean(tl.hook)}|${tl.pips.map((p) => `${p.lineIndex}@${p.takeIndex}`).join(",")}|${Boolean(tl.ctaLine)}|${tl.narration.map((n) => n.blockIndex).join(",")}`;
  };
  return shape(snapped) === shape(takes) ? snapped : null;
}

// ---------- Credencial do Facebook Login ----------

export type FbCreds = { token: string; igUserId: string; source: "cliente" | "servidor" };

/**
 * Par coerente para a Audio API: o token do Facebook Login (EAA…) com o ID da conta Instagram ligada à
 * Página. Do servidor (IG_FB_ACCESS_TOKEN + IG_FB_USER_ID) só na demo. Nunca mistura com o par do
 * Instagram Login (o ID de usuário é outro).
 */
export function pickFbCreds(
  input: { clientToken?: string | null; clientIgUserId?: string; hasClientRow: boolean; isDemo: boolean },
  env: { IG_FB_ACCESS_TOKEN?: string; IG_FB_USER_ID?: string },
): FbCreds | null {
  if (input.hasClientRow) {
    return input.clientToken && input.clientIgUserId ? { token: input.clientToken, igUserId: input.clientIgUserId, source: "cliente" } : null;
  }
  if (!input.isDemo) return null;
  const token = env.IG_FB_ACCESS_TOKEN?.trim();
  const id = env.IG_FB_USER_ID?.trim();
  return token && id ? { token, igUserId: id, source: "servidor" } : null;
}

export const MUSIC_CONNECT_HINT = "Para usar as músicas do Instagram, conecte o Instagram da loja em Ajustes.";

// ---------- Cliente HTTP (fetch global: os testes trocam por um mock) ----------

const FB_GRAPH = "https://graph.facebook.com/v23.0";

async function getJson(url: string, timeoutMs = 15000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    if (!res.ok || body?.error) throw new Error(body?.error?.message || `Instagram respondeu ${res.status}`);
    return body;
  } finally {
    clearTimeout(timer);
  }
}

/** GET /ig_audio (sem query = em alta). Erro numa busca não derruba as outras (quem chama usa allSettled). */
export async function searchIgAudio(creds: Pick<FbCreds, "token" | "igUserId">, q: { query: string | null; mood: Mood }): Promise<Candidate[]> {
  const params = new URLSearchParams({ audio_type: "music", user_id: creds.igUserId, access_token: creds.token });
  if (q.query) params.set("search_query", q.query);
  const res = await getJson(`${FB_GRAPH}/ig_audio?${params}`);
  return parseIgAudio(res, { trending: q.query === null, mood: q.mood, ...(q.query ? { fromQuery: q.query } : {}) });
}

/** GET /{ig-audio-id}: renova a prévia (download_url expira em ~1,5 dia). */
export const IG_AUDIO_FIELDS =
  "audio_id,title,display_artist,duration_in_ms,audio_type,download_url,on_platform_audio_preview_link,cover_artwork_thumbnail_uri,is_ads_eligible";

export async function fetchIgAudio(creds: Pick<FbCreds, "token">, audioId: string, mood: Mood): Promise<Candidate | null> {
  const res = await getJson(`${FB_GRAPH}/${encodeURIComponent(audioId)}?${new URLSearchParams({ fields: IG_AUDIO_FIELDS, access_token: creds.token })}`);
  return parseIgAudio(res, { trending: false, mood })[0] ?? null;
}

/** Todas as buscas em paralelo; devolve os candidatos e quantas buscas falharam. */
export async function gatherCandidates(creds: Pick<FbCreds, "token" | "igUserId">, queries: Array<{ query: string | null; mood: Mood }>) {
  const results = await Promise.allSettled(queries.map((q) => searchIgAudio(creds, q)));
  const candidates = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  const errors = results.flatMap((r) => (r.status === "rejected" ? [corta(String((r.reason as Error)?.message ?? r.reason), 160)] : []));
  return { candidates, errors };
}

/** Candidato → faixa guardada (sem os campos só da busca). */
export const toTrack = ({ originalSound: _o, adsEligible: _a, fromQuery: _f, ...t }: Candidate): IgTrack => {
  void _o;
  void _a;
  void _f;
  return t;
};

/** Nome curto para o campo `audio.name` (lista de posts, aprendizados). */
export const trackName = (t: Pick<IgTrack, "title" | "artist">) => corta(`${t.title} · ${t.artist}`, 100);

// ---------- Pedido do dono no chat ----------

export type MusicRequest = "proxima" | "sem_musica" | Mood;
export const MUSIC_REQUESTS: readonly MusicRequest[] = ["proxima", "sem_musica", ...MOODS];

export type MusicDecision =
  | { kind: "option"; track: IgTrack }
  | { kind: "off" }
  | { kind: "search"; mood: Mood }
  | { kind: "erro"; erro: string };

/**
 * "troca a música" → a próxima das 3 opções; "sem música" → tira; "põe uma mais animada" → a opção com esse
 * clima, ou uma busca nova se nenhuma das 3 for. `audioId` (revalidação do clique) precisa estar nas opções.
 */
export function musicDecision(
  audio: { ig?: IgTrack; off?: boolean; options?: IgTrack[] },
  request: string,
  audioId?: string,
): MusicDecision {
  const options = audio.options ?? [];
  const current = audio.off ? undefined : audio.ig?.audioId;
  if (audioId) {
    const track = options.find((o) => o.audioId === audioId);
    if (!track) return { kind: "erro", erro: "essa música não está mais entre as opções da Nina; peça para trocar de novo" };
    if (track.audioId === current) return { kind: "erro", erro: `o post já está com “${track.title}”` };
    return { kind: "option", track };
  }
  if (request === "sem_musica") return audio.off || !audio.ig ? { kind: "erro", erro: "o post já está sem música" } : { kind: "off" };
  if (!options.length) return { kind: "erro", erro: "a Nina ainda não escolheu as músicas deste Reel" };
  if ((MOODS as readonly string[]).includes(request)) {
    const mood = request as Mood;
    const i = optionWithMood(options, current, mood);
    return i >= 0 ? { kind: "option", track: options[i] } : { kind: "search", mood };
  }
  const at = options.findIndex((o) => o.audioId === current);
  const next = options[(at + 1) % options.length];
  if (next.audioId === current) return { kind: "erro", erro: "a Nina só achou essa música; peça uma mais animada ou mais calma" };
  return { kind: "option", track: next };
}

// ---------- Publicação ----------

export type PublishVia = "facebook" | "instagram";

/**
 * Por qual conexão publicar. Retomada usa SEMPRE a mesma da tentativa anterior (o container só é lido com o
 * token que o criou; trocar faria a publicação ficar esperando para sempre ou sair duas vezes). Sem tentativa
 * anterior: Reel com música e Página conectada → Facebook Login; o resto → a conexão de sempre.
 */
export function publishVia(input: { hasMusic: boolean; fbAvailable: boolean; previous?: { via?: PublishVia } }): PublishVia {
  if (input.previous) return input.previous.via === "facebook" && input.fbAvailable ? "facebook" : "instagram";
  return input.hasMusic && input.fbAvailable ? "facebook" : "instagram";
}

/** O container com música foi recusado de forma explícita (status ERROR)? "Ainda processando" não conta. */
export function isAudioRefusal(message: string): boolean {
  return /recusou a m[ií]dia \(ERROR\)/.test(message);
}

/**
 * Criar o container com música falhou porque o Graph RECUSOU (erro 4xx com corpo, ou sem id)? Tempo esgotado,
 * falha de rede, limite (429) e erro 5xx não contam: nesses casos tenta de novo depois, com a música.
 */
export function isCreateRejection(message: string): boolean {
  if (/tempo esgotado|falha de rede|HTTP 429|HTTP 5\d\d/i.test(message)) return false;
  return /HTTP 4\d\d|não devolveu o id/i.test(message);
}

export const AUDIO_DROPPED_NOTE = (title: string) => `🎵 O Instagram não aceitou a música de “${title}”, então o Reel saiu sem ela.`;
