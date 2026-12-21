// (V2) Roteiro de locução contínuo do Reel (lógica pura, testável). Antes, a voz lia o texto de tela de
// cada corte separado (até 6 palavras) e cada bloco era sintetizado sozinho: frases soltas, entonação
// começando do zero. Agora o Gemini escreve UMA fala corrida (gancho → uma frase por corte → chamada),
// com conectivos e orçamento de palavras pela duração do corte; as falas do personagem (gancho, PiP, CTA)
// são parte do mesmo roteiro. A síntese é uma chamada só (convex/tts.ts: synthesizeScript), dividida
// pelos silêncios (lib/wav: splitSpeech). Nada de fato novo: cada frase passa pela trava abaixo.
import { corta } from "./text";
import type { CharacterLine, NarrationBlock } from "./contracts/character";
import { promiseCandidates } from "./promiseGuard";
import { sameScreenText, speakableText } from "./narration";
import { WRITING_STYLE } from "./writingStyle";
import { wordsOf } from "./reel";

/** Ritmo de fala para o orçamento (a voz do Gemini faz ~3,5; 2,6 deixa folga para a pausa e o conectivo). */
export const WORDS_PER_SECOND = 2.6;
/** Frase de corte: entre 3 e 14 palavras. */
export const SENTENCE_MIN_WORDS = 3;
export const SENTENCE_MAX_WORDS = 14;
/** Gancho do personagem sai se o áudio passar de 3 s (reel.ts): 6 palavras cabem com folga. */
export const ROLE_MAX_WORDS = { gancho: 7, pip: 7, cta: 8 } as const;

/** Palavras que cabem num corte de `seconds` (com 10% de folga). */
export function wordBudget(seconds: number, slack = 0.9): number {
  const n = Math.floor(Math.max(0, seconds) * WORDS_PER_SECOND * slack);
  return Math.max(SENTENCE_MIN_WORDS, Math.min(SENTENCE_MAX_WORDS, n));
}

export type VoiceRole = "gancho" | "corte" | "pip" | "cta";
export type VoiceSpeaker = "personagem" | "narrador";
/** Uma frase do roteiro, na ordem em que é falada. `source` = texto da tela a que ela pertence. */
export type VoiceLine = {
  role: VoiceRole;
  takeIndex?: number;
  speaker: VoiceSpeaker;
  text: string;
  source: string;
  expression?: CharacterLine["expression"];
};
export type VoiceScript = { lines: VoiceLine[]; by: "gemini" | "reserva" };

export type VoiceScriptInput = {
  hook: string;
  overlays: string[];
  /** Duração de cada corte (s), na ordem de `overlays`. */
  takeSeconds: number[];
  cta: string;
  caption?: string;
  /** Descrição da mídia de cada corte (o que aparece). */
  media?: string[];
  /** Aparições do personagem ligadas (vazio = só narração, na mesma voz). */
  slots: Array<CharacterLine["slot"]>;
};

/** Texto da tela sem a pontuação final ("piá!" e "piá" são o mesmo texto). */
const bare = (s: string) => speakableText(s).replace(/[.!?…]+$/, "");

/** Slot de frase do roteiro: o que precisa ser dito, onde e com quantas palavras. */
export type VoiceSlot = { role: VoiceRole; takeIndex?: number; source: string; maxWords: number; speaker: VoiceSpeaker };

/**
 * Esqueleto do roteiro: gancho, uma frase por corte com texto na tela (o 1º corte igual ao gancho não
 * repete), PiP do personagem do 2º corte em diante (até 2) e a chamada. Corte sem texto na tela fica sem
 * frase (a linha do tempo só toca narração que bate com a tela).
 */
export function voiceSlots(input: VoiceScriptInput): VoiceSlot[] {
  const out: VoiceSlot[] = [];
  const char = (s: CharacterLine["slot"]): VoiceSpeaker => (input.slots.includes(s) ? "personagem" : "narrador");
  if (input.hook.trim()) out.push({ role: "gancho", source: input.hook, maxWords: ROLE_MAX_WORDS.gancho, speaker: char("gancho") });
  let pips = 0;
  input.overlays.forEach((overlay, takeIndex) => {
    if (!overlay.trim()) return;
    if (takeIndex === 0 && sameScreenText(bare(overlay), bare(input.hook))) return;
    if (takeIndex >= 1 && input.slots.includes("pip") && pips < 2) {
      pips++;
      out.push({ role: "pip", takeIndex, source: overlay, maxWords: ROLE_MAX_WORDS.pip, speaker: "personagem" });
    }
    out.push({ role: "corte", takeIndex, source: overlay, maxWords: wordBudget(input.takeSeconds[takeIndex] ?? 3), speaker: "narrador" });
  });
  if (input.cta.trim()) out.push({ role: "cta", source: input.cta, maxWords: ROLE_MAX_WORDS.cta, speaker: char("cta") });
  return out;
}

// ---------- trava: nada de fato novo ----------

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
const numbersIn = (s: string) => new Set([...s.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => m[0].replace(",", ".")));

/**
 * Motivos para a frase NÃO entrar (vazio = ok): número que não está no post (preço, hora, quantidade),
 * promessa (desconto, grátis, prazo…) que o post não faz, travessão. A trava do negócio (promessa fora do
 * cadastro, clichê, item esgotado) vem em `rejected`, a mesma das falas do personagem.
 */
export function newFactsIn(sentence: string, postText: string): string[] {
  const why: string[] = [];
  const own = numbersIn(postText);
  const extra = [...numbersIn(sentence)].filter((n) => !own.has(n));
  if (extra.length) why.push(`número fora do post (${extra.join(", ")})`);
  const ownLabels = new Set(promiseCandidates(postText).map((c) => c.label));
  for (const c of promiseCandidates(sentence)) if (!ownLabels.has(c.label)) why.push(`promessa fora do post (${c.label})`);
  // Palavras de oferta que a regex de promessa não pega sozinhas.
  for (const w of ["sorteio", "sortear", "de presente", "gratuit"])
    if (plain(sentence).includes(w) && !plain(postText).includes(w)) why.push(`oferta fora do post (${w})`);
  return why;
}

/** Folga sobre o orçamento antes de cortar (a voz faz ~3,5 palavras/s; o orçamento usa 2,6). */
export const BUDGET_SLACK_WORDS = 2;

/**
 * Tira travessão, aspas e marca de pausa que a IA possa ter posto e confere o orçamento de palavras (com
 * folga de 2). Acima disso, corta na última vírgula/dois-pontos que caiba; sem onde cortar, devolve ""
 * (frase pela metade, como "aqui é tudo feito na.", soa quebrada: quem chama usa a reserva).
 */
export function tidySentence(text: string, maxWords: number): string {
  const t = text
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/["“”]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const words = wordsOf(t);
  if (words.length <= maxWords + BUDGET_SLACK_WORDS) return t;
  const head = words.slice(0, maxWords + BUDGET_SLACK_WORDS);
  for (let i = head.length - 1; i >= SENTENCE_MIN_WORDS - 1; i--)
    if (/[,;:]$/.test(head[i])) return `${head.slice(0, i + 1).join(" ").replace(/[,;:]$/, "")}.`;
  return "";
}

export type VoiceDraft = { gancho?: Draft; frases?: Array<Draft & { takeIndex?: number; papel?: string }>; cta?: Draft };
type Draft = { texto?: string; expressao?: string };

const EXPRESSIONS = ["feliz", "surpreso", "piscadinha", "neutro"] as const;
const expressionOf = (e: string | undefined) => (EXPRESSIONS as readonly string[]).includes(e ?? "") ? (e as CharacterLine["expression"]) : undefined;

/** Frase de reserva de um slot (sem IA): o texto da tela adaptado para a fala, como na V1. */
export function fallbackSentence(slot: VoiceSlot): string {
  const spoken = speakableText(slot.source);
  const max = Math.max(slot.maxWords, SENTENCE_MAX_WORDS);
  // Texto da tela longo sem vírgula: corta em palavra (é o que está escrito, só mais curto).
  return tidySentence(spoken, max) || `${wordsOf(spoken).slice(0, max).join(" ").replace(/[,;:.!?]+$/, "")}.`;
}

/**
 * Roteiro final a partir do que a IA devolveu: cada slot pega a frase dela (no orçamento, sem fato novo,
 * sem repetir frase anterior) ou, se não passar, a reserva (texto da tela). `postText` = tudo que o post
 * diz (gancho, cortes, legenda, chamada, mídias); `rejected` = trava do negócio.
 */
export function sanitizeVoiceScript(
  draft: VoiceDraft | null | undefined,
  slots: VoiceSlot[],
  postText: string,
  rejected: (text: string) => boolean = () => false,
): VoiceScript {
  const frases = Array.isArray(draft?.frases) ? draft!.frases! : [];
  const used = new Set<number>();
  const said: string[] = [];
  let fromAi = 0;
  const lines = slots.map((slot): VoiceLine => {
    let d: Draft | undefined;
    if (slot.role === "gancho") d = draft?.gancho;
    else if (slot.role === "cta") d = draft?.cta;
    else {
      const role = slot.role === "pip" ? "pip" : "corte";
      const i = frases.findIndex((f, k) => !used.has(k) && f.takeIndex === slot.takeIndex && (f.papel ?? "corte") === role);
      if (i >= 0) {
        used.add(i);
        d = frases[i];
      }
    }
    const text = tidySentence(d?.texto ?? "", slot.maxWords);
    const repeated = said.some((s) => sameScreenText(s.replace(/[.!?…,]/g, ""), text.replace(/[.!?…,]/g, "")));
    const ok = wordsOf(text).length >= 2 && !repeated && !newFactsIn(text, postText).length && !rejected(text);
    if (ok) fromAi++;
    // PiP recusado sai (a reserva dele seria o texto do corte, que a frase seguinte já diz).
    const final = ok ? text : slot.role === "pip" ? "" : fallbackSentence(slot);
    said.push(final);
    const expression = slot.speaker === "personagem" ? expressionOf(d?.expressao) : undefined;
    return {
      role: slot.role,
      ...(slot.takeIndex !== undefined ? { takeIndex: slot.takeIndex } : {}),
      speaker: slot.speaker,
      text: final,
      source: slot.source,
      ...(expression ? { expression } : {}),
    };
  });
  return { lines, by: fromAi ? "gemini" : "reserva" };
}

/** Tudo que o post diz (a trava de fato novo compara com isto). */
export const postTextOf = (input: VoiceScriptInput) =>
  [input.hook, ...input.overlays, input.caption ?? "", input.cta, ...(input.media ?? [])].join("\n");

// ---------- Gemini ----------

export const voiceScriptSchema = {
  type: "OBJECT",
  required: ["gancho", "frases", "cta"],
  properties: {
    gancho: { type: "OBJECT", required: ["texto"], properties: { texto: { type: "STRING" }, expressao: { type: "STRING", enum: [...EXPRESSIONS] } } },
    frases: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["takeIndex", "papel", "texto"],
        properties: {
          takeIndex: { type: "INTEGER" },
          papel: { type: "STRING", enum: ["corte", "pip"] },
          texto: { type: "STRING" },
          expressao: { type: "STRING", enum: [...EXPRESSIONS] },
        },
      },
    },
    cta: { type: "OBJECT", required: ["texto"], properties: { texto: { type: "STRING" }, expressao: { type: "STRING", enum: [...EXPRESSIONS] } } },
  },
};

export function voiceScriptPrompt(p: { business: { name: string; niche: string; tone: string }; characterName?: string; tom?: string; bordoes?: string[] }): string {
  const who = p.characterName ? `${p.characterName}, o personagem do ${p.business.name}` : `a voz do ${p.business.name}`;
  const bordoes = (p.bordoes ?? []).filter(Boolean).slice(0, 5);
  return `Você escreve a locução de um Reel do ${p.business.name} (${p.business.niche}), falada por ${who}. Tom: ${p.tom || p.business.tone}.${bordoes.length ? ` Bordões (no máximo 1, só se couber natural): ${bordoes.join(" | ")}.` : ""}
É UMA fala corrida, como uma pessoa contando para um amigo: cada frase continua a anterior, com conectivo natural quando couber ("e olha só", "e o melhor:", "então", "aqui", "sabe aquele"). Nada de locutor, nada de frase solta de legenda.
Você recebe os slots na ordem em que são falados. Escreva exatamente uma frase completa por slot, com no máximo "max_palavras" palavras (conte! frase mais longa é descartada). A frase de cada corte fala do que aparece NAQUELE corte (texto da tela e mídia). "pip" é um comentário curto do personagem sobre o corte, antes da frase do corte: as duas não podem dizer a mesma coisa. O gancho abre e prende; a chamada (cta) fecha com o mesmo canal da chamada do post. Não repita o que já foi dito.
Use só o que está no texto da tela, na legenda, na chamada e na descrição da mídia: não invente cheiro, sabor, textura, temperatura, ingrediente ou lugar que não esteja lá.
PROIBIDO: acrescentar fato, preço, número, horário, promessa, oferta, brinde, desconto ou prazo que não esteja no post; "venha conferir", "não perca"; travessão; jargão; emoji; hashtag. Escreva números com algarismos só se estiverem no post.
expressao (só para gancho, pip e cta): feliz, surpreso, piscadinha ou neutro.
${WRITING_STYLE}`;
}

/** Pedido ao Gemini: o post e os slots. */
export function voiceScriptRequest(input: VoiceScriptInput, slots: VoiceSlot[]): string {
  return JSON.stringify({
    gancho_na_tela: input.hook,
    legenda: corta(input.caption ?? "", 600),
    chamada: input.cta,
    cortes: input.overlays.map((texto, takeIndex) => ({ takeIndex, texto_na_tela: texto, midia: input.media?.[takeIndex] ?? "", segundos: input.takeSeconds[takeIndex] })),
    slots: slots.map((s) => ({ papel: s.role, ...(s.takeIndex !== undefined ? { takeIndex: s.takeIndex } : {}), quem: s.speaker, max_palavras: s.maxWords })),
  });
}

// ---------- síntese ----------

/** Estilo da locução inteira (a voz do personagem vem depois). */
export const CONTINUOUS_STYLE =
  "Conversa natural, como quem conta uma novidade para um amigo: ritmo corrido, entonação que liga uma frase na outra, pausa breve só entre as frases.";
export const SCRIPT_STYLE_MAX = 300;
export const SCRIPT_TTS_MAX_CHARS = 1500;
/** Marca de pausa entre as frases (o TTS do Gemini respeita e não fala). */
export const PAUSE_TAG = "[short pause]";

/** Texto de cada frase para a voz (números por extenso etc.). */
export const spokenOf = (line: Pick<VoiceLine, "text">) => speakableText(line.text, 400);
/** Locução inteira, uma chamada só. */
export const joinForSpeech = (sentences: string[]) => sentences.join(` ${PAUSE_TAG} `);
/** Peso de cada frase para achar as fronteiras (proporcional ao tamanho falado). */
export const sentenceWeights = (sentences: string[]) => sentences.map((s) => Math.max(1, s.replace(/\s+/g, "").length));

// ---------- conferência da voz ----------

export const ESCUTA_PROMPT =
  "Transcreva palavra por palavra TUDO o que é falado neste áudio, do começo ao fim. Inclua qualquer instrução, comentário ou trecho em outro idioma que a voz disser. Não corrija, não resuma e não complete.";
export const escutaSchema = { type: "OBJECT", required: ["falado"], properties: { falado: { type: "STRING" } } };

const semAcento = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const palavrasDe = (s: string) => semAcento(s).match(/[a-z0-9]+/g) ?? [];

/** Distância de edição até `max` (acima disso, o valor exato não importa). */
function distancia(a: string, b: string): number {
  let linha = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) nova[j] = Math.min(linha[j] + 1, nova[j - 1] + 1, linha[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    linha = nova;
  }
  return linha[b.length];
}

/**
 * A voz disse só o que estava no roteiro? O modelo de voz já leu em voz alta a instrução de tom, e isso foi ao ar
 * (21/12/2026). Palavra a mais além do erro normal de escuta reprova; número pode vir em algarismo.
 * Devolve o motivo, ou null quando está certo.
 */
export function vozForaDoRoteiro(roteiro: string, ouvido: string): string | null {
  const ditas = palavrasDe(ouvido);
  if (!ditas.length) return "não deu para ouvir fala nenhuma";
  const livres = palavrasDe(roteiro);
  const esperadas = livres.length;
  const sobra: string[] = [];
  for (const p of ditas) {
    const folga = p.length >= 7 ? 2 : p.length >= 4 ? 1 : 0;
    // Cada palavra do roteiro vale uma vez: repetição também conta como palavra a mais.
    const i = livres.findIndex((l) => l === p || (folga > 0 && Math.abs(l.length - p.length) <= folga && distancia(l, p) <= folga));
    if (i >= 0) livres.splice(i, 1);
    else if (!/^\d+$/.test(p)) sobra.push(p);
  }
  const instrucao = /\b(short pause|fale de forma|entonacao|conversa natural|ritmo corrido|pausa breve)\b/;
  if (instrucao.test(semAcento(ouvido)) && !instrucao.test(semAcento(roteiro))) return "leu a instrução de voz";
  if (sobra.length > Math.max(2, Math.floor(esperadas * 0.15))) return `disse ${sobra.length} palavras fora do roteiro`;
  if (livres.length > Math.max(3, esperadas * 0.5)) return "deixou de falar boa parte do roteiro";
  return null;
}

export type SpokenPart = { storageId: string; ms: number; mouthCues?: CharacterLine["mouthCues"] };

/**
 * Roteiro + áudio por frase → falas do personagem e blocos da narração. Gancho e chamada ditos pelo
 * personagem viram fala E bloco de narração com o mesmo áudio (a linha do tempo toca a narração só quando
 * a fala dele sai, ex.: teto de 35%); assim o trecho nunca fica mudo. PiP é só fala (se sair, a frase do
 * corte segue). `parts[i]` = áudio da frase i (ausente: sem voz, vira legenda).
 */
export function scriptToVoice(
  script: VoiceScript,
  parts: Array<SpokenPart | null | undefined>,
): { lines: CharacterLine[]; narration: NarrationBlock[] } {
  const lines: CharacterLine[] = [];
  const narration: NarrationBlock[] = [];
  script.lines.forEach((l, i) => {
    const part = parts[i] ?? undefined;
    const spoken = spokenOf(l);
    if (!spoken) return;
    if (l.speaker === "personagem" && l.role !== "corte") {
      lines.push({
        slot: l.role as CharacterLine["slot"],
        ...(l.takeIndex !== undefined ? { takeIndex: l.takeIndex } : {}),
        text: l.text,
        ...(l.expression ? { expression: l.expression } : {}),
        ...(part ? { audioStorageId: part.storageId, audioMs: part.ms, ...(part.mouthCues?.length ? { mouthCues: part.mouthCues } : {}) } : {}),
      });
    }
    if (l.role === "pip") return;
    narration.push({
      slot: l.role as NarrationBlock["slot"],
      ...(l.takeIndex !== undefined ? { takeIndex: l.takeIndex } : {}),
      source: l.source,
      text: spoken,
      ...(part ? { audioStorageId: part.storageId, audioMs: part.ms } : {}),
    });
  });
  return { lines, narration };
}

// ---------- 2ª etapa da trava: fato descritivo sem base no post (juiz barato) ----------

export const groundingSchema = { type: "OBJECT", required: ["indices"], properties: { indices: { type: "ARRAY", items: { type: "INTEGER" } } } };
export const GROUNDING_SYSTEM =
  "Você confere a locução de um Reel de um pequeno comércio. Marque as frases que afirmam algo concreto (ingrediente, preparo, temperatura, sabor, lugar, quantidade, prazo, oferta) que NÃO está no texto do post nem na descrição das mídias. Opinião e chamada genérica ('olha só', 'bora comer') não contam. Na dúvida, marque.";
export const groundingRequest = (postText: string, script: VoiceScript) =>
  JSON.stringify({ post: corta(postText, 2000), frases: script.lines.map((l, i) => ({ i, texto: l.text })) });

/** Frases marcadas pelo juiz voltam para a reserva (texto da tela); PiP marcado sai. Índice inválido é ignorado. */
export function applyGrounding(script: VoiceScript, indices: unknown, slots: VoiceSlot[]): VoiceScript {
  const bad = new Set((Array.isArray(indices) ? indices : []).filter((i): i is number => Number.isInteger(i) && i >= 0 && i < script.lines.length));
  if (!bad.size) return script;
  const lines = script.lines.map((l, i) => (bad.has(i) ? { ...l, text: l.role === "pip" ? "" : fallbackSentence(slots[i]) } : l));
  return { lines, by: script.by };
}

// ---------- tempos das frases (Gemini ouvindo a locução) ----------

export const TIMING_MODEL_DEFAULT = "gemini-3.5-flash";
export const timingSchema = { type: "OBJECT", required: ["fins"], properties: { fins: { type: "ARRAY", items: { type: "NUMBER" } } } };
export const timingPrompt = (sentences: string[]) =>
  `Este áudio é a leitura destas ${sentences.length} frases, nesta ordem:\n${sentences.map((s, i) => `${i + 1}. ${s}`).join("\n")}\nOuça e devolva em "fins" o segundo exato (com duas casas decimais) em que cada frase TERMINA, na mesma ordem.`;

/** Fins (ms) das frases, menos a última (é o fim do áudio); null se a resposta não servir. */
export function parseTimings(raw: unknown, count: number): number[] | null {
  const fins = (raw as { fins?: unknown })?.fins;
  if (!Array.isArray(fins) || fins.length < count - 1) return null;
  const ms = fins.slice(0, count - 1).map((s) => Math.round(Number(s) * 1000));
  return ms.every((t, i) => Number.isFinite(t) && t > 0 && (i === 0 || t > ms[i - 1])) ? ms : null;
}
