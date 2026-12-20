// Tipos e validators dos "estilos visuais" (looks) dos posts. Arquivo sem dependências de slides.ts para
// não criar import circular (slides.ts usa o validator; looks.ts usa os dois).
import { v } from "convex/values";
import { estiloValidator, parValidator } from "./direcao";

export const LOOK_IDS = ["classico", "editorial", "recorte", "risografia", "colagem", "rabisco", "bloco", "comanda", "quadro", "autoral"] as const;
export type LookId = (typeof LOOK_IDS)[number];
export type LookPart = "capa" | "miolo" | "cta";

/** Papel de um texto derivado da Nina: o estilo reposiciona/retipografa cada papel. */
export type TextRole = "titulo" | "corpo" | "numero" | "arrasta" | "cta" | "apoio" | "assinatura";
/** Formas que o estilo Clássico usa (véu escuro e fio do CTA) e as da direção de arte; os outros estilos desenham as suas. */
export type ShapeRole = "veu" | "fio" | "arte";

/** Estilo gravado em CADA slide (o desenho do editor, a exportação e o servidor leem só o slide). */
export type SlideLook = {
  id: LookId;
  part?: LookPart;
  /** Número do slide (1…) e total, para o "Nº 01" do cabeçalho. */
  n?: number;
  total?: number;
  /** Cor da marca (#rrggbb); sem ela, a "Brasa". */
  accent?: string;
  /** Nome do negócio (cabeçalho do Editorial e da Comanda). Vocabulário fixo: nunca é promessa. */
  brand?: string;
};

export const lookIdValidator = v.union(
  v.literal("classico"),
  v.literal("editorial"),
  v.literal("recorte"),
  v.literal("risografia"),
  v.literal("colagem"),
  v.literal("rabisco"),
  v.literal("bloco"),
  v.literal("comanda"),
  v.literal("quadro"),
  v.literal("autoral"),
);
export const lookPartValidator = v.union(v.literal("capa"), v.literal("miolo"), v.literal("cta"));
export const textRoleValidator = v.union(
  v.literal("titulo"),
  v.literal("corpo"),
  v.literal("numero"),
  v.literal("arrasta"),
  v.literal("cta"),
  v.literal("apoio"),
  v.literal("assinatura"),
);
export const shapeRoleValidator = v.union(v.literal("veu"), v.literal("fio"), v.literal("arte"));
export const slideLookValidator = v.object({
  id: lookIdValidator,
  part: v.optional(lookPartValidator),
  n: v.optional(v.number()),
  total: v.optional(v.number()),
  accent: v.optional(v.string()),
  brand: v.optional(v.string()),
});
/** Estilo do post (carrossel e Reel): quem escolheu e por quê. */
export const postLookValidator = v.object({
  id: lookIdValidator,
  reason: v.string(),
  by: v.union(v.literal("nina"), v.literal("dono")),
  at: v.number(),
  /** Nome do negócio no momento da escolha (cabeçalho do Editorial/Comanda), igual no app e no servidor. */
  brand: v.optional(v.string()),
  /** Só no "Sob medida": a direção de arte deste post (lib/arteDoPost), para todo lugar desenhar igual. */
  arte: v.optional(
    v.object({
      estilo: estiloValidator,
      par: v.optional(parValidator),
      semente: v.number(),
      cor: v.optional(v.string()),
      handle: v.optional(v.string()),
      /** Palavras que quem escreveu quer em destaque na arte. */
      destaques: v.optional(v.array(v.string())),
      focos: v.optional(v.record(v.string(), v.object({ x: v.number(), y: v.number(), w: v.number(), h: v.number() }))),
      /** Caixa em volta dos rostos de cada foto: nunca cortada nem coberta. */
      rostos: v.optional(v.record(v.string(), v.object({ x: v.number(), y: v.number(), w: v.number(), h: v.number() }))),
      pertos: v.optional(v.record(v.string(), v.object({ x: v.number(), y: v.number() }))),
    }),
  ),
});
