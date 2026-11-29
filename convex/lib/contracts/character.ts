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
  /** Base 3D: id de um modelo do catálogo (public/characters/<id>.vrm) ou storageId de GLB/VRM próprio (realista). */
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
};

export type CharacterScript = {
  characterId: string;
  lines: CharacterLine[];
  /** Por que a Nina pôs (ou tirou) o personagem neste formato. */
  reason: string;
};

/** Regras anti-pitoresco que o Reel deve respeitar. */
export const CHARACTER_MAX_SCREEN_SHARE = 0.35;
export const CHARACTER_HOOK_MAX_MS = 3000;
