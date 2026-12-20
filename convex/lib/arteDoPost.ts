// O que a direção de arte do carrossel e da foto precisa do post: estilo pelo ramo, objetivo e texto (sem
// repetir o dos últimos posts), assunto e cores das fotos, fonte e cor da casa. Sem chamada de IA. Puro.
import { corta } from "./text";
import { corViva, ROSTO_PROVAVEL } from "./arte";
import { reelBrandOf } from "./brandKit";
import type { BrandKit } from "./contracts/brand";
import { direcaoPadrao, focoDaDemo, lerPedido, ordenarEstilos, sementeDe, type Estilo, type Foco } from "./direcao";
import { hasPeople } from "./imageAi";
import type { OpcoesArte } from "./looks";

type MidiaMedida = { _id: string; kind: "image" | "video"; description?: string; publicPath?: string; foco?: Foco; rosto?: Foco | null; tags?: string[]; shots?: string[]; perto?: { x: number; y: number }; cores?: string[] };

/** Casa preta, branca ou cinza não dá cor ao desenho: vale outra cor viva da casa ou a do produto. */
export const corDoPost = (kit: BrandKit | null | undefined, principal: string | undefined, dasFotos: string[]): string | undefined =>
  (principal ? corViva([principal]) ?? corViva([kit?.colors?.secondary, kit?.colors?.accent]) : undefined) ?? corViva(dasFotos) ?? principal;

export function arteDoPost(e: {
  chave: string;
  nicho: string;
  objetivo?: string;
  textos: string[];
  midias: Array<MidiaMedida | null | undefined>;
  kit?: BrandKit | null;
  handle?: string;
  /** Estilos dos últimos posts da casa, do mais novo para o mais antigo. */
  recentes: Estilo[];
  pedido?: string;
  /** Palavras que a Nina sugeriu destacar; as que não estiverem no texto são ignoradas no desenho. */
  destaques?: string[];
}): { arte: OpcoesArte & { estilo: Estilo; semente: number }; motivo: string } {
  const semente = sementeDe(e.chave);
  const midias = e.midias.filter((m): m is MidiaMedida => Boolean(m));
  const ordem = ordenarEstilos({
    nicho: e.nicho,
    objetivo: e.objetivo as never,
    texto: [...e.textos, ...midias.map((m) => m.description ?? "")].join(" "),
    temVideo: midias.some((m) => m.kind === "video"),
    recentes: e.recentes,
    pedido: e.pedido,
    semente,
  });
  const pedido = lerPedido(e.pedido).estilo;
  const escolha = ordem.find((o) => o.estilo === pedido) ?? ordem.find((o) => o.estilo !== e.recentes[0]) ?? ordem[0];
  const marca = reelBrandOf(e.kit);
  const par = direcaoPadrao({ estilo: escolha.estilo, motivo: "-", cenas: [], marca: marca.brandColor, fonteCasa: marca.brandFonts?.heading, semente }).fontes;
  const cor = corDoPost(e.kit, marca.brandColor, midias.flatMap((m) => m.cores ?? []));
  const focos: Record<string, Foco> = {};
  const rostos: Record<string, Foco> = {};
  const pertos: Record<string, { x: number; y: number }> = {};
  for (const m of midias) {
    const daDemo = focoDaDemo(m.publicPath);
    const foco = m.foco ?? daDemo;
    // Foto que ninguém mediu mas fala de gente: guarda o lugar onde o rosto costuma estar.
    const rosto = m.rosto ?? (m.rosto === undefined && !daDemo && hasPeople(m) ? ROSTO_PROVAVEL : undefined);
    if (rosto) rostos[m._id] = rosto;
    if (foco) focos[m._id] = foco;
    if (m.perto) pertos[m._id] = m.perto;
  }
  const handle = e.handle?.trim().replace(/\/+$/, "").split("/").pop()?.replace(/^@+/, "").split("?")[0];
  const destaques = (e.destaques ?? []).map((d) => corta(d.trim(), 40)).filter(Boolean).slice(0, 6);
  return { arte: { estilo: escolha.estilo, par, semente, focos, pertos, ...(Object.keys(rostos).length ? { rostos } : {}), ...(destaques.length ? { destaques } : {}), ...(cor ? { cor } : {}), ...(handle ? { handle: corta(`@${handle}`, 40) } : {}) }, motivo: escolha.motivo };
}
