// Parcerias com microinfluenciadores locais (feature leve).
// Descoberta: Firecrawl em páginas públicas (blogs, listas, imprensa) quando há chave; sem ela,
// perfis FICTÍCIOS de exemplo. Convite: na voz do dono (primeira pessoa), com experiência real na casa
// (nada de roteiro falso), sinalização #publi (Guia CONAR de publicidade por influenciadores) e nenhuma
// contrapartida (cachê, permuta, valores) que não esteja nas ofertas cadastradas pelo dono.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { BusinessContext } from "./businesses";
import { geminiJson, hasGemini } from "./lib/gemini";
import { isFoodNiche } from "./lib/niche";
import { EXAMPLE_CREATORS } from "./lib/demoExamples";
import { activeCreators } from "./lib/demoScope";
import { knowledgeBlock } from "./lib/learning";
import { consumeBudget } from "./lib/protect";
import { docAction, docMutation, tenantAction, tenantQuery } from "./lib/tenancy";
import { inventedPromises } from "./lib/guards";
import { GIFT_PROMISE } from "./lib/giftPromise";
import { publicOffers } from "./lib/serviceRule";
import { firecrawlSearch, hasFirecrawl } from "./lib/sources";
import { ctaPhone, cut, scrubPlaceholderPhones, whatsappRef, corta } from "./lib/text";

export async function listData(ctx: QueryCtx, businessId: Id<"businesses">) {
  const rows = await ctx.db
    .query("creators")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  // Havendo 3+ criadores reais (Firecrawl), os perfis fictícios de exemplo saem da lista (lib/demoScope).
  return activeCreators(rows)
    .filter((r) => r.status !== "descartado")
    .sort((a, b) => b.fit - a.fit);
}

/** Quantos criadores reais (achados na web) o negócio já tem: a busca vazia não os troca por exemplos. */
export const realCount = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) =>
    (
      await ctx.db
        .query("creators")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .collect()
    ).filter((r) => r.origin === "firecrawl").length,
});

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => listData(ctx, businessId),
});

export const dismiss = docMutation(
  "creators",
  "id",
)({
  perm: "conteudo_criar",
  args: {},
  handler: async (ctx, { id }) => ctx.db.patch(id, { status: "descartado" }),
});

/** "Desfazer" do descarte: o criador volta para a lista (com o convite, se já havia um). */
export const restore = docMutation(
  "creators",
  "id",
)({
  perm: "conteudo_criar",
  args: {},
  handler: async (ctx, { id }) => {
    if (ctx.doc.status !== "descartado") return;
    await ctx.db.patch(id, { status: ctx.doc.brief ? "briefing" : "sugerido" });
  },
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

export const discover = tenantAction({
  perm: "agentes_rodar",
  args: {},
  handler: async (ctx, { businessId }): Promise<number> => discoverImpl(ctx, businessId),
});

/** Mesma busca, sem usuário (ops da demo: `seed:refreshDemoRealOps`). Cobra o mesmo orçamento. */
export const discoverFor = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<number> => discoverImpl(ctx, businessId),
});

async function discoverImpl(ctx: ActionCtx, businessId: Id<"businesses">): Promise<number> {
  {
    await ctx.runMutation(internal.parcerias.charge, { businessId, units: 3 });
    const runId: Id<"agentRuns"> = await ctx.runMutation(internal.runs.start, {
      businessId,
      agent: "theo",
      task: "Procurando criadores de conteúdo do bairro",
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
    let items: Item[] = EXAMPLE_CREATORS.map((e) => ({ ...e, platform: "Instagram", origin: "exemplo" as const }));
    if (hasFirecrawl() && hasGemini()) {
      try {
        // Busca pelo nicho real do negócio (antes era fixa em hambúrguer, mesmo para pizzaria ou loja).
        const food = isFoodNiche(business.niche);
        const results = [
          ...(await firecrawlSearch(
            `influenciadores de ${food ? "gastronomia" : business.niche} ${city} ${food ? business.niche : "dicas"}`,
            6,
          )),
          ...(await firecrawlSearch(`${food ? "food blogger" : "criador de conteúdo"} ${city} ${business.niche} perfil instagram`, 6)),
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
          system: `Liste até 6 criadores de conteúdo ${food ? "de comida" : `que falam de ${business.niche} ou do público dele`} que atuam em ${city} e combinariam com ${business.name} (${business.niche}, ${business.neighborhood}; público: ${business.audience}). Use APENAS nomes/perfis que aparecem nas fontes; followers só se a fonte disser (senão "não informado"); fit de 0 a 1; sourceUrl exata da lista.`,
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
          line: `Busca web falhou: ${corta((error as Error).message, 100)}. Usando exemplos`,
        });
      }
    }
    // Busca sem resultado não troca criadores reais já achados por perfis de exemplo.
    if (items[0]?.origin === "exemplo" && (await ctx.runQuery(internal.parcerias.realCount, { businessId })) > 0) {
      await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Nada novo nas fontes públicas; mantive os criadores encontrados antes" });
      return 0;
    }
    await ctx.runMutation(internal.parcerias.save, { businessId, items });
    await ctx.runMutation(internal.runs.finish, {
      runId,
      status: "ok",
      detail: `${items.length} criadores ${items[0]?.origin === "exemplo" ? "de exemplo" : "encontrados em fontes públicas"}`,
    });
    return items.length;
  }
}

export const writeBrief = docAction(
  "creators",
  "creatorId",
)({
  perm: "conteudo_criar",
  args: {},
  handler: async (ctx, { creatorId }): Promise<string> => {
    await ctx.runMutation(internal.parcerias.charge, { businessId: ctx.tenant.businessId, units: 1 });
    const creator: Doc<"creators"> | null = await ctx.runMutation(internal.parcerias.getCreator, { id: creatorId });
    if (!creator) throw new ConvexError("Criador não encontrado.");
    const { business, knowledge, insights }: BusinessContext = await ctx.runQuery(internal.businesses.context, {
      businessId: creator.businessId,
    });
    // M3: a regra de atendimento (cortesia) não vira contrapartida de parceria.
    const offers = publicOffers(knowledge).map((k) => k.text);
    const base = collabBrief({
      businessName: business.name,
      niche: business.niche,
      neighborhood: business.neighborhood,
      creatorName: creator.name,
      offers,
      whatsapp: ctaPhone(business.ctas.whatsapp) || undefined,
    });
    let brief = base;
    if (hasGemini()) {
      try {
        const offerList = offers.length ? offers.map((o) => `- ${o}`).join("\n") : "(nenhuma oferta cadastrada)";
        const out = await geminiJson<{ brief: string }>({
          system: `Escreva, na PRIMEIRA PESSOA e na voz do dono do ${business.name} (${business.niche} no ${business.neighborhood}), um convite curto de collab (até 120 palavras, tom ${business.tone}) para ${creator.name} (${creator.niche}, ${creator.neighborhood}). Quem assina é o ${business.name}: nunca se apresente como Nina, assistente, agente ou IA.
Regras de promessa (obrigatórias):
- Só pode oferecer o que está em OFERTAS abaixo, com as mesmas palavras. Nunca fale de cachê, permuta, pagamento, valores em R$, consumo por conta da casa, cortesia, brinde ou desconto que não estejam em OFERTAS.
- Se OFERTAS estiver vazia, convide só para conversar sobre uma parceria, sem prometer nada.
Conteúdo: o motivo do convite (${creator.why}); o que os clientes mais elogiam; experiência real na casa, sem roteiro pronto e sem pedir avaliação positiva; sugestão de entrega 1 Reel + 3 stories; conteúdo de parceria leva #publi visível (Guia CONAR); fechar com o ${whatsappRef(business.ctas.whatsapp)}.
OFERTAS:
${offerList}
Forças atuais: ${insights
            .filter((i) => i.kind === "forca")
            .map((i) => i.title)
            .join("; ")}.${knowledgeBlock(knowledge.filter((k) => k.kind !== "oferta"))}`,
          parts: [{ text: "Escreva o convite." }],
          schema: { type: "OBJECT", required: ["brief"], properties: { brief: { type: "STRING" } } },
          temperature: 0.4,
        });
        const candidate = scrubPlaceholderPhones(cut(out.brief.trim(), 1400));
        // Trava determinística: promessa fora das ofertas ou voz errada → fica o convite base (sem promessa).
        if (candidate && !collabProblems(candidate, offers).length) brief = candidate;
      } catch {
        // mantém o convite base
      }
    }
    await ctx.runMutation(internal.parcerias.setBrief, { id: creatorId, brief });
    return brief;
  },
});

// ---------- Convite de collab: voz do dono e só as ofertas cadastradas ----------

// Contrapartidas que só podem aparecer se estiverem nas ofertas do dono (além das travas de lib/guards).
const COLLAB_TERMS: Array<[RegExp, string]> = [
  [/cach[eê]/i, "cachê"],
  [/permuta/i, "permuta"],
  [/r\$\s?\d/i, "valor em R$"],
  [/\b(pagamento|remunera[cç][aã]o|remunerad[ao]|pagamos|vamos pagar|a gente paga)\b/i, "pagamento"],
  [GIFT_PROMISE, "consumo por conta da casa"],
  [/\b(?:(?:a gente|n[óo]s|a casa|eu)\s+)?(?:oferece(?:mos)?|d[aá]|damos|manda(?:mos)?|presenteia\w*|banca\w*)\b/i, "cortesia/item de graça"],
  [/\bvalor(es)?\b/i, "valores"],
];
// O convite é do dono: nada de "Sou a Nina", "assistente", "agente de IA".
const WRONG_VOICE = /\b(sou a nina|aqui (é|e) a nina|nina aqui|assistente|agente de ia|intelig[eê]ncia artificial)\b/i;

/** Problemas do convite: promessas fora das ofertas cadastradas e voz que não é a do dono. */
export function collabProblems(text: string, offers: string[]): string[] {
  const offerText = offers.join(" ");
  const found = inventedPromises(text, offerText);
  for (const [re, label] of COLLAB_TERMS) if (re.test(text) && !re.test(offerText) && !found.includes(label)) found.push(label);
  if (WRONG_VOICE.test(text)) found.push("voz de assistente");
  return found;
}

/** Convite base (sem IA), na primeira pessoa do negócio; sem oferta cadastrada, só convida para conversar. */
export function collabBrief(p: {
  businessName: string;
  niche: string;
  neighborhood: string;
  creatorName: string;
  offers: string[];
  whatsapp?: string;
}): string {
  const contact = p.whatsapp ? `Me chama no WhatsApp ${p.whatsapp}` : "Me responde por aqui";
  const intro = `Oi, ${p.creatorName}! Aqui é do ${p.businessName}, ${p.niche} no ${p.neighborhood}. Acompanho o seu conteúdo e acho que combina com a casa.`;
  if (!p.offers.length) {
    return [
      intro,
      "Queria conversar sobre uma parceria com você: a ideia é você conhecer a casa e, se curtir, contar do seu jeito, sem roteiro pronto.",
      "Todo conteúdo de parceria leva #publi visível (Guia CONAR).",
      `${contact} e a gente conversa sobre o formato.`,
    ].join("\n");
  }
  return [
    intro,
    `O que temos para oferecer hoje: ${p.offers[0]}.`,
    "Se fizer sentido, a ideia é você viver a experiência real e contar do seu jeito, sem roteiro pronto (sugestão: 1 Reel + 3 stories).",
    "Todo conteúdo de parceria leva #publi visível (Guia CONAR).",
    `${contact} para a gente combinar.`,
  ].join("\n");
}
