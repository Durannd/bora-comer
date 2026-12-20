// Limites do plano no mês (os números moram em lib/planos). O mês vira no dia 1º, no horário de Brasília.
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { planoEmVigor } from "./acesso";
import { hasFeature } from "./features";
import { PLANOS, recursoDoPlano } from "./planos";

type Ctx = Pick<QueryCtx, "db">;
type Negocio = Doc<"businesses">;

const mesAtual = (agora: number) => new Date(agora - 3 * 3600000).toISOString().slice(0, 7);
export const inicioDoMes = (agora = Date.now()) => Date.parse(`${mesAtual(agora)}-01T00:00:00-03:00`);

/** "Seu plano tem 5 posts por mês e todos já foram usados. Dia 1º tem mais." + o Premium, para quem é do Básico. */
function acabou(business: Negocio, limite: number, oQue: string, todos: string, recurso: "posts" | "stories" | "mensagens" | null): string {
  const plano = planoEmVigor(business);
  const mais = plano === "basico" && recurso ? ` No ${PLANOS.premium.nome} são ${recursoDoPlano("premium", recurso).limite}.` : "";
  return `Seu plano tem ${limite} ${oQue} por mês e ${todos}. Dia 1º tem mais.${mais}`;
}

/** Posts do mês: aprovados (o que conta no plano), quantos são Reel, e criados. Desfez a aprovação, não conta. */
export async function usoDePosts(ctx: Ctx, businessId: Negocio["_id"], agora = Date.now()) {
  const inicio = inicioDoMes(agora);
  // Um post pode ser aprovado bem depois de criado.
  const posts = await ctx.db
    .query("posts")
    .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("createdAt", inicio - 90 * 86400000))
    .collect();
  const aprovados = posts.filter(
    (p) => (p.approvedAt ?? 0) >= inicio && ["aprovado", "agendado", "publicando", "publicado"].includes(p.status),
  );
  return {
    aprovados: aprovados.length,
    reels: aprovados.filter((p) => p.format === "reel").length,
    criados: posts.filter((p) => p.createdAt >= inicio).length,
  };
}

/** Por que não cabe mais um post no mês (null = cabe). `criar`: conta também os rascunhos. */
export async function semPostNoMes(ctx: Ctx, business: Negocio, opts: { reel?: boolean; criar?: boolean } = {}): Promise<string | null> {
  const plano = planoEmVigor(business);
  if (!plano) return null;
  const uso = await usoDePosts(ctx, business._id);
  const posts = recursoDoPlano(plano, "posts").limite;
  if (posts !== null && uso.aprovados >= posts) return acabou(business, posts, "posts", "todos já foram usados", "posts");
  const reels = recursoDoPlano(plano, "reels").limite;
  if (opts.reel && reels !== null && uso.reels >= reels)
    return `${acabou(business, reels, "vídeos", "todos já foram usados", null)} Foto e carrossel continuam.`;
  const criados = recursoDoPlano(plano, "posts_criados").limite;
  if (opts.criar && criados !== null && uso.criados >= criados)
    return "Já criei muitos posts para você neste mês. Aprove um dos que estão em Posts ou espere o dia 1º.";
  return null;
}

/** Stories avulsos do mês: aprovados (o que conta no plano) e criados. O que acompanha um post nem passa por aqui. */
export async function usoDeStories(ctx: Ctx, businessId: Negocio["_id"], agora = Date.now()) {
  const inicio = inicioDoMes(agora);
  const aprovados = await ctx.db
    .query("stories")
    .withIndex("by_business_approved", (q) => q.eq("businessId", businessId).gte("approvedAt", inicio))
    .collect();
  const criados = await ctx.db
    .query("stories")
    .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("createdAt", inicio))
    .collect();
  return { aprovados: aprovados.length, criados: criados.length };
}

/** Por que não cabe mais um story avulso no mês (null = cabe). `criar`: conta também os que não foram aprovados. */
export async function semStoryNoMes(ctx: Ctx, business: Negocio, opts: { criar?: boolean } = {}): Promise<string | null> {
  const plano = planoEmVigor(business);
  if (!plano) return null;
  const uso = await usoDeStories(ctx, business._id);
  const limite = recursoDoPlano(plano, "stories").limite;
  if (limite !== null && uso.aprovados >= limite)
    return `${acabou(business, limite, "stories avulsos", "todos já foram usados", "stories")} O story que acompanha um post continua saindo.`;
  const criados = recursoDoPlano(plano, "stories_criados").limite;
  if (opts.criar && criados !== null && uso.criados >= criados)
    return "Já montei muitos stories para você neste mês. Aprove um dos que estão em Posts ou espere o dia 1º.";
  return null;
}

/** Conta uma mensagem do dono ao assistente; no limite do plano, recusa. Chame depois de consumeBudget (cria a linha do dia). */
export async function contarMensagem(ctx: MutationCtx, business: Negocio): Promise<void> {
  const plano = planoEmVigor(business);
  if (!plano) return;
  const dias = await ctx.db
    .query("usage")
    .withIndex("by_business_day", (q) => q.eq("businessId", business._id).gte("day", `${mesAtual(Date.now())}-01`))
    .collect();
  const limite = recursoDoPlano(plano, "mensagens").limite;
  if (limite !== null && dias.reduce((n, d) => n + (d.mensagens ?? 0), 0) >= limite)
    throw new ConvexError(`${acabou(business, limite, "mensagens", "todas já foram usadas", "mensagens")} Aprovar posts continua funcionando.`);
  const hoje = dias.at(-1);
  if (hoje) await ctx.db.patch(hoje._id, { mensagens: (hoje.mensagens ?? 0) + 1 });
}

/** Por que este negócio não usa o personagem, já no texto para o dono (null = usa). Única regra: flag e plano. */
export function semPersonagem(business: Negocio): string | null {
  if (!hasFeature(business, "personagem")) return "Por enquanto não tenho personagem nos vídeos. Posso fazer o Reel com as suas fotos.";
  if (!recursoDoPlano(planoEmVigor(business), "personagem").liberado)
    return `O personagem com voz faz parte do plano ${PLANOS.premium.nome}. Os planos estão em Ajustes.`;
  return null;
}

export function exigePersonagem(business: Negocio): void {
  const motivo = semPersonagem(business);
  if (motivo) throw new ConvexError(motivo);
}
