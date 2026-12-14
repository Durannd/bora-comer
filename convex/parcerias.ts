// Parcerias com microinfluenciadores locais (feature leve).
// Descoberta: Firecrawl em páginas públicas (blogs, listas, imprensa) quando há chave; sem ela,
// perfis FICTÍCIOS de exemplo. Convite: na voz do dono (primeira pessoa), com experiência real na casa
// (nada de roteiro falso), sinalização #publi (Guia CONAR de publicidade por influenciadores) e nenhuma
// contrapartida (cachê, permuta, valores) que não esteja nas ofertas cadastradas pelo dono.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { BusinessContext } from "./businesses";
import { hasLlm, llmJson } from "./lib/llm";
import { EXAMPLE_CREATORS } from "./lib/demoExamples";
import { knowledgeBlock } from "./lib/learning";
import { consumeBudget } from "./lib/protect";
import { docAction, docMutation, tenantAction, tenantQuery } from "./lib/tenancy";
import { inventedPromises } from "./lib/guards";
import { firecrawlSearch, hasFirecrawl } from "./lib/sources";
import { ctaPhone, cut, scrubPlaceholderPhones, whatsappRef } from "./lib/text";
import { verticalProfile, verticalPromptBlock, type BusinessType } from "./lib/vertical";


/** Perfis fictícios de fallback por vertical (sempre com ".exemplo" no @). */
function exampleCreatorsFor(type: ReturnType<typeof verticalProfile>["type"]): Array<{
  name: string;
  handle: string;
  platform: string;
  niche: string;
  neighborhood: string;
  followers: string;
  fit: number;
  why: string;
  origin: "exemplo";
}> {
  if (type === "produtos_fisicos") {
    return [
      {
        name: "Duda Descobre Curitiba",
        handle: "@dudadescobre.exemplo",
        platform: "Instagram",
        niche: "achados e compras locais",
        neighborhood: "Centro / Mercês",
        followers: "16 mil",
        fit: 0.9,
        why: "Público do bairro, mostra produtos e lojas locais com opinião honesta",
        origin: "exemplo",
      },
      {
        name: "Bairro em Pauta",
        handle: "@bairroempauta.exemplo",
        platform: "Instagram",
        niche: "vida de bairro",
        neighborhood: "Curitiba",
        followers: "31 mil",
        fit: 0.78,
        why: "Audiência local interessada em novidades, presentes e comércio de rua",
        origin: "exemplo",
      },
      {
        name: "Casa da Ju",
        handle: "@casadaju.exemplo",
        platform: "Instagram",
        niche: "casa e lifestyle",
        neighborhood: "Água Verde",
        followers: "8 mil",
        fit: 0.7,
        why: "Microinfluenciadora com engajamento alto em produtos úteis para casa",
        origin: "exemplo",
      },
    ];
  }
  if (type === "servicos") {
    return [
      {
        name: "Bairro em Pauta",
        handle: "@bairroempauta.exemplo",
        platform: "Instagram",
        niche: "vida de bairro",
        neighborhood: "Curitiba",
        followers: "31 mil",
        fit: 0.86,
        why: "Audiência local que procura indicações de serviços e profissionais da região",
        origin: "exemplo",
      },
      {
        name: "Duda Descobre Curitiba",
        handle: "@dudadescobre.exemplo",
        platform: "Instagram",
        niche: "experiências locais",
        neighborhood: "Centro / Mercês",
        followers: "16 mil",
        fit: 0.8,
        why: "Mostra experiências reais com opinião honesta e público concentrado na cidade",
        origin: "exemplo",
      },
      {
        name: "Rotina da Ju",
        handle: "@rotinadaju.exemplo",
        platform: "Instagram",
        niche: "rotina, casa e bem-estar",
        neighborhood: "Água Verde",
        followers: "8 mil",
        fit: 0.72,
        why: "Microinfluenciadora com engajamento alto em organização, autocuidado e serviços",
        origin: "exemplo",
      },
    ];
  }
  return EXAMPLE_CREATORS.map((e) => ({ ...e, platform: "Instagram", origin: "exemplo" as const }));
}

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

/** "Desfazer" do descarte: o criador volta para a lista (com o convite, se já havia um). */
export const restore = docMutation(
  "creators",
  "id",
)({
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
  args: {},
  handler: async (ctx, { businessId }): Promise<number> => {
    await ctx.runMutation(internal.parcerias.charge, { businessId, units: 3 });
    const runId: Id<"agentRuns"> = await ctx.runMutation(internal.runs.start, {
      businessId,
      agent: "theo",
      task: "Procurando microinfluenciadores locais",
    });
    const { business }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
    const vertical = verticalProfile(business);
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
    let items: Item[] = exampleCreatorsFor(vertical.type);
    if (hasFirecrawl() && hasLlm()) {
      try {
        const queries =
          vertical.type === "alimentacao"
            ? [`influenciadores de gastronomia ${city} hambúrguer`, `food blogger ${city} melhores hamburguerias perfil instagram`]
            : vertical.type === "produtos_fisicos"
              ? [`influenciadores ${city} achados lojas presentes perfil instagram`, `microinfluenciadores ${city} moda lifestyle lojas locais`]
              : [`influenciadores ${city} serviços locais beleza casa perfil instagram`, `microinfluenciadores ${city} lifestyle serviços locais`];
        const results = [...(await firecrawlSearch(queries[0], 6)), ...(await firecrawlSearch(queries[1], 6))];
        const urls = new Set(results.map((r) => r.url));
        const out = await llmJson<{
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
          system: `Liste até 6 criadores de conteúdo que atuam em ${city} e combinariam com ${business.name} (${business.niche}, ${business.neighborhood}; público: ${business.audience}). ${verticalPromptBlock(vertical)} Use APENAS nomes/perfis que aparecem nas fontes; followers só se a fonte disser (senão "não informado"); fit de 0 a 1; sourceUrl exata da lista.`,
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
    const vertical = verticalProfile(business);
    const offers = knowledge.filter((k) => k.kind === "oferta").map((k) => k.text);
    const base = collabBrief({
      businessName: business.name,
      niche: business.niche,
      neighborhood: business.neighborhood,
      creatorName: creator.name,
      offers,
      whatsapp: ctaPhone(business.ctas.whatsapp) || undefined,
      businessType: vertical.type,
    });
    let brief = base;
    if (hasLlm()) {
      try {
        const offerList = offers.length ? offers.map((o) => `- ${o}`).join("\n") : "(nenhuma oferta cadastrada)";
        const out = await llmJson<{ brief: string }>({
          system: `Escreva, na PRIMEIRA PESSOA e na voz do dono do ${business.name} (${business.niche} no ${business.neighborhood}), um convite curto de collab (até 120 palavras, tom ${business.tone}) para ${creator.name} (${creator.niche}, ${creator.neighborhood}). ${verticalPromptBlock(vertical)} Quem assina é o ${business.name}: nunca se apresente como Nina, assistente, agente ou IA.
Regras de promessa (obrigatórias):
- Só pode oferecer o que está em OFERTAS abaixo, com as mesmas palavras. Nunca fale de cachê, permuta, pagamento, valores em R$, consumo por conta da casa, cortesia, brinde ou desconto que não estejam em OFERTAS.
- Se OFERTAS estiver vazia, convide só para conversar sobre uma parceria, sem prometer nada.
Conteúdo: o motivo do convite (${creator.why}); o que os clientes mais elogiam; experiência real no negócio, sem roteiro pronto e sem pedir avaliação positiva; sugestão de entrega 1 Reel + 3 stories; conteúdo de parceria leva #publi visível (Guia CONAR); fechar com o ${whatsappRef(business.ctas.whatsapp)}.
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
  [/por (nossa|minha) conta|por conta da casa|consumo (liberado|incluso|inclu[ií]do)|on the house/i, "consumo por conta da casa"],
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
  businessType?: BusinessType;
}): string {
  const vertical = verticalProfile(p.businessType ?? "alimentacao");
  const place =
    vertical.type === "produtos_fisicos" ? { fit: "a loja", visit: "conhecer a loja" } : vertical.type === "servicos" ? { fit: "o negócio", visit: "conhecer o nosso trabalho" } : { fit: "a casa", visit: "conhecer a casa" };
  const contact = p.whatsapp ? `Me chama no WhatsApp ${p.whatsapp}` : "Me responde por aqui";
  const intro = `Oi, ${p.creatorName}! Aqui é do ${p.businessName}, ${p.niche} no ${p.neighborhood}. Acompanho o seu conteúdo e acho que combina com ${place.fit}.`;
  if (!p.offers.length) {
    return [
      intro,
      `Queria conversar sobre uma parceria com você: a ideia é você ${place.visit} e, se curtir, contar do seu jeito, sem roteiro pronto.`,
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
