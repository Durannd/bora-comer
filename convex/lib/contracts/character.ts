/**
 * Contrato do personagem/influencer digital da marca (Onda 2: criador D + Reel E).
 * O criador grava `CharacterConfig`; a Nina grava `CharacterScript` no post; o Reel lê os dois.
 * Mudanças aqui só por adição.
 */

export type CharacterStyle = "estilizado" | "mascote" | "realista";
export type CharacterVoice =
  | { kind: "nenhuma" } // fala vira legenda palavra a palavra
  | { kind: "gemini"; voiceName: string; stylePrompt?: string };

export type CharacterAppearances = {
  gancho: boolean; // abre o vídeo falando o gancho (≤3s)
  pip: boolean; // pequeno no canto comentando
  cta: boolean; // fecha chamando para a ação
  ninaDecide: boolean; // a Nina liga/desliga por formato/objetivo
};

export type CharacterConfig = {
  name: string; // ex.: "Seu Zé", "Bora"
  style: CharacterStyle;
  /** Base 3D: id do catálogo ("boneco", "mascote") ou storageId de GLB próprio (realista, Avaturn). */
  baseModel: string;
  /** Sliders 0..1 (morphs de corpo/rosto), por nome livre definido pelo criador. */
  morphs: Record<string, number>;
  /** Peças trocáveis por slot (cabelo, roupa, avental, acessório...): id da peça. */
  parts: Record<string, string>;
  /** Cores por slot (pele, cabelo, roupa, olhos...) em hex. */
  colors: Record<string, string>;
  personality: { bordoes: string[]; tom: string };
  voice: CharacterVoice;
  appearances: CharacterAppearances;
  /** Miniatura PNG renderizada no criador (storageId), para cards e WhatsApp. */
  thumbnailStorageId?: string;
  /**
   * (Adição D3) Miniatura pronta em public/ (caminho público, ex.: "/characters/thumbs/seu-bora.png"): PNG com
   * fundo transparente, plano médio. Usada quando não há `thumbnailStorageId` (personagem exemplo da demo).
   */
  thumbnailUrl?: string;
  /** (Adição D) Texto bordado no peito do avental/camisa (nome ou sigla da marca). */
  logoText?: string;
  /**
   * (Adição D4) Retrato de estúdio gerado por IA de imagem a partir do 3D (e da selfie, se houver): PNGs
   * transparentes 1024px, plano médio, mesmo enquadramento, ao pixel. É o que o Reel mostra (2D animado).
   * Cada valor é um storageId ou, só no exemplo da demo, um caminho de public/characters/portraits/.
   * Só o servidor grava (a ação de gerar ou a migração da demo).
   */
  portraits?: CharacterPortraits;
  /** (Adição D4) Estilo com que os retratos foram gerados. */
  portraitStyle?: PortraitStyle;
  /**
   * (Adição D5) Kit de rosto: recortes (patches) do neutro com a boca em cada forma, a parte de cima em cada
   * expressão e os olhos fechados. O Reel compõe neutro + cima + boca + piscar. Só existe junto com `portraits`
   * (os recortes são do neutro). Só o servidor grava.
   */
  faceKit?: FaceKit;
};

/** Formas de boca do lip-sync (visemas simplificados). "repouso" = boca do neutro (sem recorte). */
export type MouthShape = "repouso" | "fechada" | "entreaberta" | "aberta" | "o" | "ei" | "fv";
export const MOUTH_SHAPES: Exclude<MouthShape, "repouso">[] = ["fechada", "entreaberta", "aberta", "o", "ei", "fv"];
/**
 * Estados da parte de cima do rosto (sobrancelhas/olhos/testa; no pet, orelhas). "N" = neutro (sem recorte).
 * Os de olhar (olharE/olharD/olharCima) são opcionais: só existem quando o kit traz.
 */
export type UpperState = "N" | "sobrancelhas" | "pergunta" | "franzir" | "sorriso" | "semicerrado" | "olharE" | "olharD" | "olharCima";
export const UPPER_STATES: Exclude<UpperState, "N">[] = ["sobrancelhas", "pergunta", "franzir", "sorriso", "semicerrado", "olharE", "olharD", "olharCima"];
/** Caixa [x0, y0, x1, y1] em px do retrato (lado `FaceKit.size`). */
export type KitBox = [number, number, number, number];
/** Recorte: storageId ou, só na demo, caminho de public/characters/portraits/<id>/kit/. */
export type KitPatch = { src: string; box: KitBox };
export type FaceKitKind = "humano" | "mascote" | "objeto";
export type FaceKit = {
  /** Lado do retrato a que as caixas se referem (1024). */
  size: number;
  kind?: FaceKitKind;
  mouth: Partial<Record<Exclude<MouthShape, "repouso">, KitPatch>>;
  upper: Partial<Record<Exclude<UpperState, "N">, KitPatch>>;
  /** Olhos fechados (piscar). */
  blink?: KitPatch;
};

/** Boca por fala: forma a partir de `t` ms (do início do áudio/fala), em ordem. */
export type MouthCue = { t: number; s: MouthShape };
/**
 * (D5) Direção de atuação da fala, em ms do início da fala: trilha da parte de cima do rosto, acenos
 * (ênfase), inclinações de cabeça (pergunta) e piscadas (pausas e ritmo).
 */
export type ActingTrack = {
  track: Array<{ t: number; s: UpperState }>;
  nods: number[];
  tilts: Array<{ a: number; b: number }>;
  blinks: number[];
};

export type PortraitStyle = "estilizado" | "realista" | "mascote";
export type PortraitKey = "neutro" | "feliz" | "falando" | "piscando";
/** neutro é obrigatório; sem as outras, o Reel usa o neutro e anima só o corpo. */
export type CharacterPortraits = { neutro: string } & Partial<Record<Exclude<PortraitKey, "neutro">, string>>;

export type CharacterLine = {
  /** Em que momento: gancho (início), pip (durante o take `takeIndex`), cta (cartão final). */
  slot: "gancho" | "pip" | "cta";
  takeIndex?: number;
  text: string; // ≤ ~12 palavras
  expression?: "feliz" | "surpreso" | "piscadinha" | "neutro";
  /** Áudio TTS gerado (storageId) e duração em ms; ausente quando voz = nenhuma. */
  audioStorageId?: string;
  audioMs?: number;
  /** (D5) Boca pela voz (visemas do PCM do TTS). Ausente: o Reel deriva do envelope ou das palavras. */
  mouthCues?: MouthCue[];
  /** (D5) Atuação gerada pelas regras do texto (lib/acting). Ausente: o Reel gera na hora. */
  acting?: ActingTrack;
};

/**
 * (V1) Bloco da narração contínua: a MESMA voz do personagem lê o texto que está na tela quando ele não
 * está falando (gancho sem personagem, texto de cada corte, chamada final). `source` é o texto da tela
 * de onde a fala saiu: se o dono mudar o texto depois, o bloco não bate mais e aquele trecho fica mudo
 * (nunca narra algo diferente da tela).
 */
export type NarrationBlock = {
  slot: "gancho" | "corte" | "cta";
  /** Corte (índice em post.takes) quando slot = "corte". */
  takeIndex?: number;
  source: string;
  /** Texto falado: o da tela adaptado para a fala (sem hashtag/emoji, números por extenso). */
  text: string;
  audioStorageId?: string;
  audioMs?: number;
};

export type CharacterScript = {
  characterId: string;
  lines: CharacterLine[];
  /** Por que a Nina pôs (ou tirou) o personagem neste formato. */
  reason: string;
  /** (V1) Narração contínua na voz do personagem (ausente: voz "nenhuma" ou roteiro antigo). */
  narration?: NarrationBlock[];
  /** (V2) Roteiro de locução contínuo (frases na ordem falada) e como a voz foi gerada. */
  voiceScript?: StoredVoiceScript;
};

/** (V2) Roteiro de locução guardado no post (lib/voiceScript). */
export type StoredVoiceScript = {
  lines: Array<{ role: "gancho" | "corte" | "pip" | "cta"; takeIndex?: number; speaker: "personagem" | "narrador"; text: string }>;
  /** Quem escreveu: o Gemini ou a reserva (texto da tela). */
  by: "gemini" | "reserva";
  /** continua = 1 TTS dividido nos silêncios; por_frase = fallback 1 TTS por frase; sem_audio = TTS falhou; sem_voz = voz "nenhuma". */
  method: "continua" | "por_frase" | "sem_audio" | "sem_voz";
};

/** Regras anti-pitoresco que o Reel deve respeitar. */
export const CHARACTER_MAX_SCREEN_SHARE = 0.35;
export const CHARACTER_HOOK_MAX_MS = 3000;
