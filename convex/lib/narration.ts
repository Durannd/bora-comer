// (V1) Narração contínua do Reel, lado puro (testável): quem fala (regra da voz), o que fala (o texto da
// tela adaptado para a fala) e quais blocos ainda batem com a tela. (V2) O roteiro falado agora vem de
// lib/voiceScript (fala corrida, uma frase por corte); `speakableText` segue como a forma de dizer cada
// frase e como reserva, e `narrationTargets` é o método V1 (texto de tela por bloco), mantido como
// referência e para a medição antes/depois. Encaixe na linha do tempo: reel.ts (buildReelTimeline).
//
// REGRA DA VOZ
// - Personagem ativo com voz Gemini → a narração usa a MESMA voz (voiceName + stylePrompt): uma pessoa só.
// - Personagem com voz "nenhuma" → sem narração (respeita a escolha do dono: fala vira legenda).
// - Sem personagem → sem narração. Não existe hoje preferência explícita de voz no negócio.
//   TODO(config): quando o negócio ganhar "voz do narrador" própria (ex.: businesses.narratorVoice), passe-a
//   em `businessVoice` e a narração sai com ela, mesmo sem personagem.
import { corta } from "./text";
import type { CharacterConfig, NarrationBlock } from "./contracts/character";

export type NarrationVoice = { voiceName: string; stylePrompt?: string };

export function narrationVoice(
  config: Pick<CharacterConfig, "voice"> | null | undefined,
  businessVoice?: NarrationVoice | null,
): { voice: NarrationVoice | null; reason: string } {
  if (config) {
    if (config.voice.kind === "gemini")
      return {
        voice: { voiceName: config.voice.voiceName, ...(config.voice.stylePrompt ? { stylePrompt: config.voice.stylePrompt } : {}) },
        reason: "A narração usa a mesma voz do personagem.",
      };
  }
  // Reel mudo afasta quem assiste: sem voz no personagem, a narração usa a voz do negócio ou a padrão do narrador.
  if (businessVoice?.voiceName) return { voice: businessVoice, reason: "A narração usa a voz escolhida para o negócio." };
  return { voice: DEFAULT_NARRATOR, reason: "Sem voz no personagem: a narração usa a voz padrão do narrador." };
}

/** Voz padrão do narrador (Gemini TTS) quando nem o personagem nem o negócio escolheram uma. */
export const DEFAULT_NARRATOR: NarrationVoice = { voiceName: "Achird", stylePrompt: "caloroso e animado, como quem chama o cliente no balcão" };

// ---------- números por extenso (pt-BR) ----------

const UNITS = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "catorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const TENS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const HUNDREDS = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];

function under1000(n: number, fem: boolean): string {
  if (n === 100) return "cem";
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) parts.push(fem && h > 1 ? HUNDREDS[h].replace(/os$/, "as") : HUNDREDS[h]);
  if (rest) {
    if (rest < 20) parts.push(rest === 1 && fem ? "uma" : rest === 2 && fem ? "duas" : UNITS[rest]);
    else {
      const t = Math.floor(rest / 10);
      const u = rest % 10;
      parts.push(u ? `${TENS[t]} e ${u === 1 && fem ? "uma" : u === 2 && fem ? "duas" : UNITS[u]}` : TENS[t]);
    }
  }
  return parts.join(" e ");
}

/** Inteiro 0..999.999 por extenso ("vinte e nove", "mil e quinhentos"); fora disso, os dígitos. */
export function numberToWords(n: number, fem = false): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999) return String(n);
  if (n < 20) return n === 1 && fem ? "uma" : n === 2 && fem ? "duas" : UNITS[n];
  if (n < 1000) return under1000(n, fem);
  const th = Math.floor(n / 1000);
  const rest = n % 1000;
  const head = th === 1 ? "mil" : `${under1000(th, fem)} mil`;
  if (!rest) return head;
  // "mil e quinhentos", "mil e vinte"; "mil duzentos e trinta"
  const joiner = rest < 100 || rest % 100 === 0 ? " e " : " ";
  return `${head}${joiner}${under1000(rest, fem)}`;
}

const toInt = (s: string) => Number(s.replace(/\./g, ""));
const ORDINALS_M = ["", "primeiro", "segundo", "terceiro", "quarto", "quinto", "sexto", "sétimo", "oitavo", "nono", "décimo"];
const UNIT_WORDS: Record<string, [string, string, boolean]> = {
  kg: ["quilo", "quilos", false],
  g: ["grama", "gramas", false],
  ml: ["mililitro", "mililitros", false],
  l: ["litro", "litros", false],
  km: ["quilômetro", "quilômetros", false],
  min: ["minuto", "minutos", false],
};

/**
 * Texto da tela → texto falado. Tira hashtag, emoji, link e símbolo; @perfil vira o nome; preço, hora,
 * porcentagem, "2x", ordinal e números até 999.999 por extenso; palavra toda em maiúsculas vira minúscula
 * (a voz não soletra). Nunca acrescenta informação: só muda a forma de dizer o que já está escrito.
 */
export function speakableText(screen: string, maxChars = 280): string {
  let s = ` ${screen} `;
  s = s.replace(/https?:\/\/\S+|www\.\S+/gi, " ");
  s = s.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, " ");
  s = s.replace(/(^|\s)@([\p{L}\p{N}_.]+)/gu, (_m, pre: string, h: string) => `${pre}${h.replace(/[._]+/g, " ")}`);
  s = s.replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}️‍⃣]/gu, " ");
  // Preço: R$ 29,90 / R$29 / R$ 1.299,00
  s = s.replace(/R\$\s?(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?/g, (_m, int: string, cents?: string) => {
    const r = toInt(int);
    const c = cents ? Number(cents.padEnd(2, "0")) : 0;
    const reais = `${numberToWords(r)} ${r === 1 ? "real" : "reais"}`;
    return c ? `${reais} e ${numberToWords(c)} ${c === 1 ? "centavo" : "centavos"}` : reais;
  });
  // Hora: 18h, 18h30, 18:30
  s = s.replace(/\b([01]?\d|2[0-3])(?:h|:)([0-5]\d)\b/gi, (_m, h: string, m: string) => {
    const hh = Number(h);
    const mm = Number(m);
    return mm ? `${numberToWords(hh, true)} e ${numberToWords(mm)}` : `${numberToWords(hh, true)} ${hh === 1 ? "hora" : "horas"}`;
  });
  s = s.replace(/\b([01]?\d|2[0-3])h\b/gi, (_m, h: string) => `${numberToWords(Number(h), true)} ${Number(h) === 1 ? "hora" : "horas"}`);
  s = s.replace(/(\d+)\s?%/g, (_m, n: string) => `${numberToWords(Number(n))} por cento`);
  s = s.replace(/\b(\d+)x\b/gi, (_m, n: string) => `${numberToWords(Number(n), true)} ${Number(n) === 1 ? "vez" : "vezes"}`);
  s = s.replace(/\b(10|[1-9])\s?([ºª])/g, (_m, n: string, o: string) => (o === "ª" ? ORDINALS_M[Number(n)].replace(/o$/, "a") : ORDINALS_M[Number(n)]));
  s = s.replace(/\b(\d+)\s?(kg|g|ml|l|km|min)\b/gi, (_m, n: string, u: string) => {
    const [one, many, fem] = UNIT_WORDS[u.toLowerCase()];
    return `${numberToWords(Number(n), fem)} ${Number(n) === 1 ? one : many}`;
  });
  // Números soltos até 6 dígitos (telefone e afins ficam como estão).
  s = s.replace(/(^|[^\d.,-])(\d{1,3}(?:\.\d{3})+|\d{1,6})(?![\d.,-]*\d)/g, (m, pre: string, n: string) => {
    const v = toInt(n);
    return Number.isFinite(v) && v <= 999_999 ? `${pre}${numberToWords(v)}` : m;
  });
  s = s.replace(/\s&\s/g, " e ");
  s = s.replace(/[*_~`|•·»«"“”<>[\]{}^]/g, " ");
  s = s.replace(/\s+([,.!?;:])/g, "$1");
  s = s.replace(/([!?.])\1+/g, "$1");
  // Palavra inteira em maiúsculas (≥ 4 letras) vira minúscula; siglas curtas ficam.
  s = s.replace(/\p{Lu}{4,}/gu, (w) => w.toLowerCase());
  s = s.replace(/\s+/g, " ").trim();
  s = s.replace(/^[,.;:!?\-–—]+\s*/, "");
  if (s.length > maxChars) {
    const cut = corta(s, maxChars);
    s = cut.slice(0, Math.max(cut.lastIndexOf(" "), Math.floor(maxChars * 0.6))).replace(/[,;:\-–—]+$/, "");
  }
  if (s && !/[.!?…]$/.test(s)) s += ".";
  return /[\p{L}\p{N}]/u.test(s) ? s : "";
}

/** Mesmo texto de tela? (espaço e caixa não contam). */
export const sameScreenText = (a: string | undefined, b: string | undefined) =>
  (a ?? "").replace(/\s+/g, " ").trim().toLowerCase() === (b ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Blocos a narrar (sem áudio ainda): gancho, o texto de cada corte e a chamada final. Texto de corte
 * igual ao gancho não repete. A linha do tempo decide depois quais tocam (o personagem tem prioridade).
 */
export function narrationTargets(input: { hook: string; overlays: string[]; cta: string }): NarrationBlock[] {
  const out: NarrationBlock[] = [];
  const hookText = speakableText(input.hook);
  if (hookText) out.push({ slot: "gancho", source: input.hook, text: hookText });
  input.overlays.forEach((overlay, takeIndex) => {
    const text = speakableText(overlay);
    if (!text) return;
    if (takeIndex === 0 && hookText && sameScreenText(text, hookText)) return;
    out.push({ slot: "corte", takeIndex, source: overlay, text });
  });
  const ctaText = speakableText(input.cta);
  if (ctaText) out.push({ slot: "cta", source: input.cta, text: ctaText });
  return out;
}
