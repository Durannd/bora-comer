// Parcerias com microinfluenciadores locais (feature leve).
// Descoberta: Firecrawl em páginas públicas (blogs, listas, imprensa) quando há chave; sem ela,
// perfis FICTÍCIOS de exemplo. Briefing: a Nina escreve a proposta de collab com experiência real
// (nada de roteiro falso), sinalização #publi (Guia CONAR de publicidade por influenciadores) e
// só ofertas cadastradas pelo dono.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { BusinessContext } from "./businesses";
import { geminiJson, hasGemini } from "./lib/gemini";
import { knowledgeBlock } from "./lib/learning";
import { consumeBudget } from "./lib/protect";
import { docAction, docMutation, tenantAction, tenantQuery } from "./lib/tenancy";
import { firecrawlSearch, hasFirecrawl } from "./lib/sources";
import { ctaPhone, cut, scrubPlaceholderPhones, whatsappRef } from "./lib/text";

export async function listData(ctx: QueryCtx, businessId: Id<"businesses">) {
  const rows = await ctx.db
    .query("creators")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  return rows.filter((r) => r.status !== "descartado").sort((a, b) => b.fit - a.fit);
}

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => listData(ctx, businessId),
});

export const dismiss = docMutation(
  "creators",
  "id",
)({
  args: {},
  handler: async (ctx, { id }) => ctx.db.patch(id, { status: "descartado" }),
});

export const charge = internalMutation({
  args: { businessId: v.id("businesses"), units: v.number() },
  handler: async (ctx, { businessId, units }) => consumeBudget(ctx, businessId, units),
});

export const save = internalMutation({
  args: {
    businessId: v.id("businesses"),
    items: v.array(
      v.object({
        name: v.string(),
        handle: v.string(),
        platform: v.string(),
        niche: v.string(),
        neighborhood: v.string(),
        followers: v.string(),
        fit: v.number(),
        why: v.string(),
        origin: v.union(v.literal("exemplo"), v.literal("firecrawl")),
        sourceUrl: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, { businessId, items }) => {
    const old = await ctx.db
      .query("creators")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    for (const o of old) if (o.status === "sugerido") await ctx.db.delete(o._id);
    const kept = new Set(old.filter((o) => o.status !== "sugerido").map((o) => o.handle));
    for (const it of items)
      if (!kept.has(it.handle)) await ctx.db.insert("creators", { businessId, ...it, status: "sugerido", createdAt: Date.now() });
  },
});

export const setBrief = internalMutation({
  args: { id: v.id("creators"), brief: v.string() },
  handler: async (ctx, { id, brief }) => ctx.db.patch(id, { brief, status: "briefing" }),
});

export const getCreator = internalMutation({
  args: { id: v.id("creators") },
  handler: async (ctx, { id }) => ctx.db.get(id),
});

// Perfis FICTÍCIOS para a demo (nomes e @ inventados).
const EXAMPLES = [
  {
    name: "Carol Come Curitiba",
    handle: "@carolcomecwb.exemplo",
    niche: "hambúrguer e lanches",
    neighborhood: "Mercês / Bom Retiro",
    followers: "18 mil",
    fit: 0.92,
    why: "Público do bairro, posta reviews honestos de hamburguerias toda semana",
  },
  {
    name: "Rolê de Sexta",
    handle: "@roledesexta.exemplo",
    niche: "rolês e bares",
    neighborhood: "Centro / São Francisco",
    followers: "42 mil",
    fit: 0.81,
    why: "Audiência 20–30 anos que sai na sexta — o público do objetivo",
  },
  {
    name: "Gordices do Pedro",
    handle: "@gordicesdopedro.exemplo",
    niche: "comfort food",
    neighborhood: "Água Verde",
    followers: "9 mil",
    fit: 0.74,
    why: "Microinfluenciador com engajamento alto e foco em delivery",
  },
  {
    name: "Veggie CWB",
    handle: "@veggiecwb.exemplo",
    niche: "vegetariano",
    neighborhood: "Curitiba",
    followers: "12 mil",
    fit: 0.63,
    why: "Fala com o público que pede opção vegetariana (gap apontado pela Lia)",
  },
];

export const discover = tenantAction({
  args: {},
  handler: async (ctx, { businessId }): Promise<number> => {
    await ctx.runMutation(internal.parcerias.charge, { businessId, units: 3 });
    const runId: Id<"agentRuns"> = await ctx.runMutation(internal.runs.start, {
      businessId,
      agent: "theo",
      task: "Procurando microinfluenciadores locais",
    });
    const { business }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
    const city = business.city.split(",")[0];
    type Item = {
      name: string;
      handle: string;
      platform: string;
      niche: string;
      neighborhood: string;
      followers: string;
      fit: number;
      why: string;
      origin: "exemplo" | "firecrawl";
      sourceUrl?: string;
    };
    let items: Item[] = EXAMPLES.map((e) => ({ ...e, platform: "Instagram", origin: "exemplo" as const }));
    if (hasFirecrawl() && hasGemini()) {
      try {
        const results = [
          ...(await firecrawlSearch(`influenciadores de gastronomia ${city} hambúrguer`, 6)),
          ...(await firecrawlSearch(`food blogger ${city} melhores hamburguerias perfil instagram`, 6)),
        ];
        const urls = new Set(results.map((r) => r.url));
        const out = await geminiJson<{
          items: Array<{
            name: string;
            handle: string;
            niche: string;
            neighborhood: string;
            followers: string;
            fit: number;
            why: string;
            sourceUrl: string;
          }>;
        }>({
          system: `Liste até 6 criadores de conteúdo de comida que atuam em ${city} e combinariam com ${business.name} (${business.niche}, ${business.neighborhood}; público: ${business.audience}). Use APENAS nomes/perfis que aparecem nas fontes; followers só se a fonte disser (senão "não informado"); fit de 0 a 1; sourceUrl exata da lista.`,
          parts: [{ text: JSON.stringify(results.map((r) => ({ titulo: r.title, url: r.url, trecho: r.snippet }))) }],
          schema: {
            type: "OBJECT",
            required: ["items"],
            properties: {
              items: {
                type: "ARRAY",
                items: {
                  type: "OBJECT",
                  required: ["name", "handle", "niche", "neighborhood", "followers", "fit", "why", "sourceUrl"],
                  properties: {
                    name: { type: "STRING" },
                    handle: { type: "STRING" },
                    niche: { type: "STRING" },
                    neighborhood: { type: "STRING" },
                    followers: { type: "STRING" },
                    fit: { type: "NUMBER" },
                    why: { type: "STRING" },
                    sourceUrl: { type: "STRING" },
                  },
                },
              },
            },
          },
          temperature: 0,
        });
        const found = out.items
          .filter((i) => urls.has(i.sourceUrl) && i.name)
          .map((i) => ({
            name: cut(i.name, 60),
            handle: cut(i.handle, 40) || "—",
            platform: "Instagram",
            niche: cut(i.niche, 60),
            neighborhood: cut(i.neighborhood, 60),
            followers: cut(i.followers, 30),
            fit: Math.min(1, Math.max(0, i.fit)),
            why: cut(i.why, 200),
            origin: "firecrawl" as const,
            sourceUrl: i.sourceUrl,
          }));
        if (found.length) items = found;
      } catch (error) {
        await ctx.runMutation(internal.runs.log, {
          runId,
          line: `Busca web falhou: ${(error as Error).message.slice(0, 100)} — usando exemplos`,
        });
      }
    }
    await ctx.runMutation(internal.parcerias.save, { businessId, items });
    await ctx.runMutation(internal.runs.finish, {
      runId,
      status: "ok",
      detail: `${items.length} criadores ${items[0]?.origin === "exemplo" ? "de exemplo" : "encontrados em fontes públicas"}`,
    });
    return items.length;
  },
});

export const writeBrief = docAction(
  "creators",
  "creatorId",
)({
  args: {},
  handler: async (ctx, { creatorId }): Promise<string> => {
    await ctx.runMutation(internal.parcerias.charge, { businessId: ctx.tenant.businessId, units: 1 });
    const creator: Doc<"creators"> | null = await ctx.runMutation(internal.parcerias.getCreator, { id: creatorId });
    if (!creator) throw new ConvexError("Criador não encontrado.");
    const { business, knowledge, insights }: BusinessContext = await ctx.runQuery(internal.businesses.context, {
      businessId: creator.businessId,
    });
    const offers = knowledge.filter((k) => k.kind === "oferta").map((k) => k.text);
    let brief = [
      `Olá, ${creator.name}! Somos o ${business.name}, ${business.niche} no ${business.neighborhood}.`,
      `Contrapartida: o consumo é por nossa conta; cachê, se houver, a combinar.`,
      `Convite: venha provar a casa e, se curtir, conte do seu jeito. Sem roteiro pronto.`,
      `Sugestão de entrega: 1 Reel mostrando a experiência real + 3 stories.`,
      `Sinalização obrigatória: #publi ou "parceria paga" no início (Guia CONAR de publicidade por influenciadores).`,
      offers.length
        ? `Oferta que pode ser citada: ${offers[0]}.`
        : "Não temos cupom/oferta neste momento — por favor, não prometa desconto.",
      ctaPhone(business.ctas.whatsapp) ? `Chamada: pedidos pelo WhatsApp ${ctaPhone(business.ctas.whatsapp)}.` : "",
    ]
      .filter(Boolean)
      .join("\n");
    if (hasGemini()) {
      try {
        const out = await geminiJson<{ brief: string }>({
          system: `Você é Nina. Escreva um convite de collab curto (até 140 palavras, tom ${business.tone}) do ${business.name} para ${creator.name} (${creator.niche}, ${creator.neighborhood}). Regras: diga logo no começo a contrapartida (o consumo é por conta da casa; cachê, se houver, a combinar); experiência real na casa, sem roteiro falso e sem pedir avaliação positiva; entrega sugerida 1 Reel + 3 stories; exigir #publi/"parceria paga" visível (Guia CONAR); destacar o que os clientes mais elogiam e o motivo do convite (${creator.why}); citar SOMENTE ofertas vigentes da base de conhecimento (se não houver, dizer que não há cupom); CTA com o ${whatsappRef(business.ctas.whatsapp)}. Forças atuais: ${insights
            .filter((i) => i.kind === "forca")
            .map((i) => i.title)
            .join("; ")}.${knowledgeBlock(knowledge)}`,
          parts: [{ text: "Escreva o convite." }],
          schema: { type: "OBJECT", required: ["brief"], properties: { brief: { type: "STRING" } } },
          temperature: 0.5,
        });
        if (out.brief.trim()) brief = scrubPlaceholderPhones(cut(out.brief, 1400));
      } catch {
        // mantém o convite base
      }
    }
    await ctx.runMutation(internal.parcerias.setBrief, { id: creatorId, brief });
    return brief;
  },
});
