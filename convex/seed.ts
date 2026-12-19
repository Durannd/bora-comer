// Seed da demo: o "Bora Comer" é um restaurante FICTÍCIO em Curitiba.
// Todas as avaliações abaixo são sintéticas (regulamento 6.9: nada de dado pessoal real).
import { v } from "convex/values";
import { internalMutation, mutation, type MutationCtx } from "./_generated/server";
import { requireOpsToken } from "./lib/protect";
import type { Doc, Id } from "./_generated/dataModel";
import { DEMO_SLUG } from "./businesses";
import { fixDanglingWhatsapp, pseudonymize, repairTruncatedAtLimit } from "./lib/text";
import { simulateMetrics } from "./lib/learning";
import { endOfDayBrt, excerptOf, summaryText, verdict } from "./lib/workOrders";
import { exampleCreators, exampleVisibilityRun, isExampleRun } from "./lib/demoExamples";
import { activeCompetitors, hasEnoughRealCompetitors, isRealCollectedSignal } from "./lib/demoScope";
import { archiveSeedCompetitors } from "./competitors";
import { ensureCatalogPublicIds } from "./catalog";
import { DEMO_MEDIA, demoMediaPath, stockDescription } from "./lib/demoMedia";
import { internal } from "./_generated/api";
import { libraryNoise } from "./lib/libraryNoise";
import { publicInstagramHandle } from "./lib/publicPage";

const DAY = 86400000;

type SeedReview = {
  source: "google" | "ifood" | "instagram" | "reclameaqui";
  rating?: number;
  daysAgo: number;
  text: string;
  kind?: "review" | "comment" | "mention";
};

const OWN_REVIEWS: SeedReview[] = [
  {
    source: "google",
    rating: 5,
    daysAgo: 2,
    text: "O smash duplo é absurdo de bom, crocante na borda e suculento. Atendimento simpático no balcão.",
  },
  {
    source: "ifood",
    rating: 2,
    daysAgo: 1,
    text: "Hambúrguer chegou frio e a batata murcha. Demorou 70 minutos, uma pena porque o sabor é bom.",
  },
  { source: "ifood", rating: 3, daysAgo: 3, text: "Sabor ótimo mas a embalagem vazou o molho todo na sacola." },
  {
    source: "google",
    rating: 4,
    daysAgo: 4,
    text: "Lugar aconchegante, música boa. Achei o preço do combo um pouco caro para a porção de fritas.",
  },
  { source: "instagram", daysAgo: 1, kind: "comment", text: "Vocês fazem opção vegetariana? Queria levar minha namorada" },
  { source: "ifood", rating: 1, daysAgo: 5, text: "Pedido errado, veio sem bacon e sem o refrigerante. Ninguém respondeu no chat." },
  { source: "google", rating: 5, daysAgo: 6, text: "Melhor burger do Mercês! O pão brioche é feito lá mesmo. Recomendo o de costela." },
  { source: "ifood", rating: 2, daysAgo: 7, text: "Entrega muito demorada de novo. Chegou fria. Sexta à noite é impossível pedir." },
  { source: "instagram", daysAgo: 2, kind: "comment", text: "Esse vídeo da chapa me deu fome demais 😍 vou hoje" },
  { source: "google", rating: 4, daysAgo: 9, text: "Comida muito saborosa. Só a espera que foi longa, uns 40 minutos para sentar." },
  { source: "ifood", rating: 5, daysAgo: 10, text: "Perfeito, chegou quentinho e bem embalado. Batata rústica deliciosa." },
  { source: "reclameaqui", rating: 1, daysAgo: 12, text: "Cobraram taxa de entrega duas vezes no meu cartão e até agora não estornaram." },
  { source: "google", rating: 3, daysAgo: 13, text: "Burger bom mas faltam opções vegetarianas no cardápio. Só tem um e acabou." },
  { source: "ifood", rating: 2, daysAgo: 14, text: "Batata chegou mole e fria, o hambúrguer estava bom. Embalagem precisa melhorar." },
  { source: "instagram", daysAgo: 4, kind: "comment", text: "Qual o horário de vocês no domingo? No Google tá diferente" },
  { source: "google", rating: 5, daysAgo: 16, text: "Atendimento excelente, a equipe é muito educada. Voltarei com certeza." },
  { source: "ifood", rating: 4, daysAgo: 18, text: "Gostoso e bem servido, mas demorou um pouco mais que o previsto." },
  { source: "google", rating: 2, daysAgo: 20, text: "Achei caro pelo tamanho. R$ 42 num burger que é menor que o da concorrência." },
  { source: "ifood", rating: 5, daysAgo: 22, text: "Sabor incrível, o molho da casa é viciante." },
  { source: "google", rating: 4, daysAgo: 25, text: "Ambiente legal para ir com amigos, chopp gelado. Fila grande no sábado." },
  { source: "ifood", rating: 1, daysAgo: 27, text: "Atrasou 1h20 e chegou frio. Nunca mais peço por delivery." },
  { source: "google", rating: 5, daysAgo: 35, text: "O melhor smash de Curitiba, sem exagero. Ponto da carne perfeito." },
  { source: "google", rating: 5, daysAgo: 41, text: "Adorei o atendimento e o milkshake de doce de leite." },
  { source: "ifood", rating: 4, daysAgo: 45, text: "Muito bom, chegou rápido dessa vez." },
  { source: "google", rating: 5, daysAgo: 50, text: "Hambúrguer delicioso, porção generosa de fritas. Preço justo." },
  { source: "ifood", rating: 5, daysAgo: 55, text: "Excelente como sempre, entrega rápida e quentinha." },
  { source: "google", rating: 4, daysAgo: 62, text: "Bom demais, só senti falta de uma opção sem glúten." },
  { source: "ifood", rating: 5, daysAgo: 70, text: "Top! Melhor custo-benefício do bairro." },
  { source: "google", rating: 5, daysAgo: 78, text: "Fui no aniversário e a equipe trouxe uma vela no brownie. Amei!" },
  { source: "instagram", daysAgo: 6, kind: "mention", text: "Marcou a gente no story: 'sexta é dia de Bora Comer 🍔'" },
];

const COMPETITORS = [
  {
    name: "Smash do Largo",
    neighborhood: "São Francisco",
    rating: 4.6,
    reviewCount: 2140,
    postsPerWeek: 5,
    topFormats: ["Reels de bastidor da chapa", "Enquetes nos stories", "Collab com criadores locais"],
    strengths: ["Entrega própria com bag térmica", "Combo vegetariano fixo", "Responde 90% das avaliações"],
    notes: "Posta Reels às 18h de quinta a domingo; usa o som original da chapa.",
    reviews: [
      { rating: 5, text: "Chegou quentinho em 30 minutos, bag térmica deles faz diferença." },
      { rating: 5, text: "Tem burger de grão-de-bico que é muito bom, finalmente uma opção veggie decente." },
      { rating: 4, text: "Bom, mas o ambiente é pequeno." },
    ],
  },
  {
    name: "Brasa Burger Co.",
    neighborhood: "Batel",
    rating: 4.4,
    reviewCount: 3890,
    postsPerWeek: 3,
    topFormats: ["Carrossel de lançamento", "Fotos de produto com luz de estúdio"],
    strengths: ["Programa de fidelidade no WhatsApp", "Cardápio sazonal mensal"],
    notes: "Usa muito WhatsApp para pedidos diretos (sem comissão) com cupom de 10% na primeira compra.",
    reviews: [
      { rating: 4, text: "Pedi pelo WhatsApp com cupom e chegou rápido." },
      { rating: 3, text: "Caro, mas é gostoso." },
      { rating: 5, text: "O burger do mês de dezembro estava sensacional." },
    ],
  },
  {
    name: "Chapa Quente Curitiba",
    neighborhood: "Água Verde",
    rating: 4.1,
    reviewCount: 980,
    postsPerWeek: 1,
    topFormats: ["Fotos estáticas do cardápio"],
    strengths: ["Preço baixo", "Porção grande"],
    notes: "Quase não posta; perfil desatualizado. Muitas reclamações de atendimento.",
    reviews: [
      { rating: 2, text: "Atendente mal-educado e demorou muito." },
      { rating: 5, text: "Barato e bem servido." },
      { rating: 3, text: "Ok, nada demais." },
    ],
  },
];

/** Ops: recria o tenant da demo do zero (idempotente). Exige ADMIN_TOKEN (falha fechada sem ele). */
export const resetDemo = mutation({
  args: { adminToken: v.optional(v.string()) },
  handler: async (ctx, { adminToken }) => {
    requireOpsToken(adminToken);
    return seedDemo(ctx);
  },
});

/**
 * Ops (QA L14): tira da biblioteca da DEMO o que é teste (fotos de evento/escritório, duplicatas). Exige
 * ADMIN_TOKEN, roda simulado por padrão (só lista) e, com `apply: true`, só marca `excluded` (some da
 * biblioteca e da Nina, volta pelo "Incluir de novo"): nada é apagado.
 * Uso: seed:cleanDemoLibraryOps com {"adminToken":"…"} para listar; com "apply": true para aplicar.
 */
export const cleanDemoLibraryOps = internalMutation({
  args: { adminToken: v.string(), apply: v.optional(v.boolean()) },
  handler: async (ctx, { adminToken, apply }) => {
    requireOpsToken(adminToken);
    // Só a demo: nenhum negócio real é tocado.
    const demo = (await ctx.db.query("businesses").collect()).find((b) => b.isDemo && (b.slug === DEMO_SLUG || b.publicSlug === DEMO_SLUG));
    if (!demo) return { applied: false, items: [] };
    const rows = await ctx.db
      .query("media")
      .withIndex("by_business", (q) => q.eq("businessId", demo._id))
      .collect();
    const items = libraryNoise(rows);
    if (apply) for (const it of items) await ctx.db.patch(it.id as Id<"media">, { excluded: true });
    return { applied: Boolean(apply), items };
  },
});

async function demoBusiness(ctx: MutationCtx) {
  const demo = await ctx.db
    .query("businesses")
    .withIndex("by_slug", (q) => q.eq("slug", DEMO_SLUG))
    .unique();
  if (!demo?.isDemo) throw new Error("Demo não encontrada (rode seed:resetDemoOps).");
  return demo;
}

/**
 * Ops (idempotente): com 3+ concorrentes reais na demo (Firecrawl/Places/manual), arquiva os de exemplo
 * (não apaga). O Theo já faz isso sozinho ao achar concorrentes; este é o gatilho manual.
 * Uso: `npx convex run --prod seed:archiveDemoExamplesOps`.
 */
export const archiveDemoExamplesOps = internalMutation({
  args: {},
  handler: async (ctx) => {
    const demo = await demoBusiness(ctx);
    const archived = await archiveSeedCompetitors(ctx, demo._id);
    const rows = await ctx.db
      .query("competitors")
      .withIndex("by_business", (q) => q.eq("businessId", demo._id))
      .collect();
    return {
      archived,
      active: activeCompetitors(rows).map((c) => `${c.name} (${c.origin})`),
      archivedTotal: rows.filter((c) => c.archivedAt).length,
    };
  },
});

/**
 * Ops: dispara na demo tudo o que hoje é real, em sequência espaçada: Theo (concorrentes via Firecrawl,
 * arquiva os de exemplo ao achar 3+), criadores via Firecrawl, comentários do Instagram como sinais,
 * números do Instagram, SEO do site pelo PageSpeed e (opcional) uma medição da Vera.
 * Uso: `npx convex run --prod seed:refreshDemoRealOps` (ou com '{"vera":true}').
 */
export const refreshDemoRealOps = internalMutation({
  args: { vera: v.optional(v.boolean()) },
  handler: async (ctx, { vera }) => {
    const demo = await demoBusiness(ctx);
    const businessId = demo._id;
    await ctx.scheduler.runAfter(0, internal.theo.run, { businessId });
    await ctx.scheduler.runAfter(5000, internal.parcerias.discoverFor, { businessId });
    await ctx.scheduler.runAfter(10000, internal.ingest.sync.syncProvider, { businessId, provider: "instagram" });
    await ctx.scheduler.runAfter(15000, internal.instagram.sync, { businessId });
    await ctx.scheduler.runAfter(20000, internal.seo.checkSite, { businessId });
    // A Vera é a mais cara (12 unidades do orçamento): só quando pedida.
    if (vera) await ctx.scheduler.runAfter(25000, internal.vera.startInternal, { businessId });
    return { businessId, scheduled: ["theo", "criadores", "comentarios_instagram", "analytics_instagram", "pagespeed", ...(vera ? ["vera"] : [])] };
  },
});

const DEMO_CATALOG_IMAGE: Record<string, string> = {
  "smash duplo": "/demo-media/smash-burger.jpg",
  "burger de costela": "/demo-media/burger-costela.jpg",
  "batata rústica": "/demo-media/batata-rustica.jpg",
  "milkshake de doce de leite": "/demo-media/milkshake.jpg",
};

/** Liga as fotos reais do banco da demo aos itens homônimos. Só preenche item sem imagem. */
async function linkDemoCatalogImages(ctx: MutationCtx, businessId: Id<"businesses">): Promise<number> {
  const [items, mediaRows] = await Promise.all([
    ctx.db.query("catalogItems").withIndex("by_business_updated", (q) => q.eq("businessId", businessId)).collect(),
    ctx.db.query("media").withIndex("by_business", (q) => q.eq("businessId", businessId)).collect(),
  ]);
  let linked = 0;
  for (const item of items) {
    if (item.imageMediaId) continue;
    const path = DEMO_CATALOG_IMAGE[item.name.trim().toLowerCase()];
    if (!path) continue;
    const media = mediaRows.find((row) => row.publicPath === path && row.kind === "image" && !row.uploaderUserId);
    if (!media) continue;
    await ctx.db.patch(item._id, { imageMediaId: media._id });
    linked += 1;
  }
  return linked;
}

/**
 * Migração não-destrutiva da demo já existente: abre a vitrine do Ravi Close, grava a carteira fictícia
 * de devnet e semeia o catálogo SOMENTE quando o campo/item não existe. Não reativa loja desligada de
 * propósito, não sobrescreve carteira e não apaga pedidos/conversas. Uso: `npx convex run --prod seed:ensureCloseDemoOps`.
 */
export const ensureCloseDemoOps = internalMutation({
  args: {},
  handler: async (ctx) => {
    const demo = await demoBusiness(ctx);
    const now = Date.now();
    const patch: Partial<Pick<Doc<"businesses">, "storeSlug" | "storeActive" | "storeTheme" | "salesWallet" | "ctas">> = {};
    if (demo.storeSlug === undefined) patch.storeSlug = DEMO_SLUG;
    if (demo.storeActive === undefined) patch.storeActive = true;
    // A demo pública precisa mostrar o formato mais visual sem impor essa escolha aos negócios novos.
    if (demo.storeTheme === undefined) patch.storeTheme = { template: "vitrine" as const, motion: "suave" as const };
    const social = await ctx.db
      .query("socialSnapshots")
      .withIndex("by_business", (q) => q.eq("businessId", demo._id))
      .order("desc")
      .first();
    const instagram = publicInstagramHandle(social?.username, demo.ctas.instagram);
    if (instagram && instagram !== demo.ctas.instagram) patch.ctas = { ...demo.ctas, instagram };
    if (!demo.salesWallet) {
      patch.salesWallet = {
        address: "Gv7kWrFVQULt5Uze8earpV751Gqo5UoyHwMjTHvG7by7",
        cluster: "devnet" as const,
        connectedBy: "manual" as const,
        token: "SOL" as const,
        updatedAt: now,
      };
    }
    if (Object.keys(patch).length) await ctx.db.patch(demo._id, patch);

    const rows = await ctx.db
      .query("catalogItems")
      .withIndex("by_business_updated", (q) => q.eq("businessId", demo._id))
      .collect();
    const key = (name: string) => name.trim().toLowerCase();
    let catalogInserted = 0;
    for (const item of CLOSE_DEMO_CATALOG) {
      const existing = rows.find((row) => key(row.name) === key(item.name));
      if (existing) {
        const presentationPatch: Record<string, unknown> = {};
        if (existing.category === undefined && item.category) presentationPatch.category = item.category;
        if (existing.sortOrder === undefined && item.sortOrder !== undefined) presentationPatch.sortOrder = item.sortOrder;
        if (existing.featured === undefined && item.featured !== undefined) presentationPatch.featured = item.featured;
        if (existing.tags === undefined && item.tags) presentationPatch.tags = item.tags;
        if (Object.keys(presentationPatch).length) await ctx.db.patch(existing._id, presentationPatch);
        continue;
      }
      await ctx.db.insert("catalogItems", {
        businessId: demo._id,
        ...item,
        currency: "BRL",
        source: "seed",
        active: true,
        createdAt: now,
        updatedAt: now,
      });
      catalogInserted += 1;
    }

    // Fatos operacionais mínimos da demo: sem eles o agente público teria vitrine, mas não saberia
    // responder horário/endereço/entrega. Idempotente e sem sobrescrever o que o dono editou.
    const knowledgeRows = await ctx.db
      .query("knowledge")
      .withIndex("by_business", (q) => q.eq("businessId", demo._id))
      .collect();
    const hasFact = (re: RegExp) => knowledgeRows.some((row) => row.kind === "fato" && re.test(row.text));
    const facts = [
      { re: /hor[aá]rio|abre|abrimos|funciona|funcionamos/i, text: "Horário de funcionamento: terça a domingo, 18h às 23h30; sábado e domingo também no almoço, 11h30 a 15h" },
      { re: /^endereço:/i, text: "Endereço: Praça 29 de Março, 120, Mercês, Curitiba" },
      { re: /^política de entrega:/i, text: "Política de entrega: retirada no balcão e entrega por apps parceiros; o prazo depende do app" },
    ];
    let knowledgeInserted = 0;
    for (const fact of facts) {
      if (hasFact(fact.re)) continue;
      await ctx.db.insert("knowledge", { businessId: demo._id, kind: "fato", text: fact.text, audience: "publico" as const, createdAt: now });
      knowledgeInserted += 1;
    }
    // Itens semeados direto no banco também precisam do identificador público opaco antes da primeira visita.
    await ensureCatalogPublicIds(ctx, demo._id);
    await seedStockMedia(ctx, demo._id, now);
    const imagesLinked = await linkDemoCatalogImages(ctx, demo._id);
    return { businessId: demo._id, patched: Object.keys(patch), catalogInserted, catalogTotal: rows.length + catalogInserted, knowledgeInserted, imagesLinked };
  },
});

export const repairDemoCopyOps = internalMutation({
  args: {},
  handler: async (ctx) => {
    const demo = await demoBusiness(ctx);
    let actions = 0;
    let posts = 0;
    const actionRows = await ctx.db
      .query("actions")
      .withIndex("by_business", (q) => q.eq("businessId", demo._id))
      .collect();
    for (const row of actionRows) {
      const title = repairTruncatedAtLimit(row.title, 90);
      if (title !== row.title) {
        await ctx.db.patch(row._id, { title });
        actions += 1;
      }
    }
    const postRows = await ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", demo._id))
      .collect();
    for (const row of postRows) {
      const title = repairTruncatedAtLimit(row.title, 90);
      const hook = repairTruncatedAtLimit(row.hook, 140);
      const rationale = repairTruncatedAtLimit(row.rationale, 400);
      const caption = fixDanglingWhatsapp(row.caption, row.cta.text, demo.ctas.whatsapp);
      if (title !== row.title || hook !== row.hook || rationale !== row.rationale || caption !== row.caption) {
        await ctx.db.patch(row._id, {
          ...(title !== row.title ? { title } : {}),
          ...(hook !== row.hook ? { hook } : {}),
          ...(rationale !== row.rationale ? { rationale } : {}),
          ...(caption !== row.caption ? { caption } : {}),
        });
        posts += 1;
      }
    }
    return { businessId: demo._id, actions, posts };
  },
});

/** Mesmo reset pelo terminal: `npx convex run seed:resetDemoOps`. */
export const resetDemoOps = internalMutation({
  args: {},
  handler: async (ctx) => seedDemo(ctx),
});

/** Linha real que o reset mantém (lib/demoScope): concorrente pesquisado, criador achado na web, sinal coletado por API, medição real da Vera. */
function keepOnReset(table: (typeof DEMO_TABLES)[number], row: Record<string, unknown>): boolean {
  // "manual" fica de fora: na demo é o que um convidado cadastrou pelo copiloto.
  if (table === "competitors") return row.origin === "firecrawl" || row.origin === "places";
  if (table === "creators") return row.origin === "firecrawl";
  if (table === "signals") return isRealCollectedSignal(row.collectedVia as string | undefined);
  if (table === "visibilityRuns") return row.status === "pronto" && !isExampleRun(row as { engine?: string });
  // Números do Instagram são sempre reais; o SEO do site (PageSpeed da página pública) também.
  if (table === "socialSnapshots") return true;
  if (table === "seoChecks") return row.scope === "site";
  return false;
}

/** Tabelas apagadas no reset da demo (todas indexadas por businessId). */
const DEMO_TABLES = [
  "characters",
  "competitors",
  "signals",
  "insights",
  "trends",
  "actions",
  "posts",
  "stories",
  "agentRuns",
  "reports",
  "knowledge",
  "knowledgeArchive",
  "creators",
  "visibilityRuns",
  "ingestRuns",
  "reputationSnapshots",
  "seoChecks",
  "socialSnapshots",
  "workOrders",
  "copilotJobs",
] as const;

type CloseCatalogSeed = {
  name: string;
  kind: "produto" | "servico";
  description: string;
  priceCents: number;
  unit: string;
  availability: "disponivel" | "acabou" | "pausado";
  stockQuantity: number;
  category?: string;
  sortOrder?: number;
  featured?: boolean;
  tags?: string[];
};

// Catálogo vivo da demo do Ravi Close: usado tanto no seed completo quanto na migração idempotente
// de demos já existentes em produção (sem resetar/apagar nada).
const CLOSE_DEMO_CATALOG: CloseCatalogSeed[] = [
  { name: "Smash duplo", kind: "produto" as const, description: "Dois smashs, queijo, picles e molho da casa no brioche.", priceCents: 3200, unit: "un", availability: "disponivel" as const, stockQuantity: 24, category: "Burgers", sortOrder: 1, featured: true, tags: ["da casa"] },
  { name: "Burger de costela", kind: "produto" as const, description: "Costela desfiada, queijo e maionese defumada.", priceCents: 4200, unit: "un", availability: "disponivel" as const, stockQuantity: 16, category: "Burgers", sortOrder: 2 },
  { name: "Burger vegetariano", kind: "produto" as const, description: "Burger de grão-de-bico com queijo e maionese da casa.", priceCents: 3400, unit: "un", availability: "acabou" as const, stockQuantity: 0, category: "Burgers", sortOrder: 3, tags: ["vegetariano"] },
  { name: "Batata rústica", kind: "produto" as const, description: "Porção crocante com sal de páprica.", priceCents: 1800, unit: "porção", availability: "disponivel" as const, stockQuantity: 30, category: "Acompanhamentos", sortOrder: 10 },
  { name: "Molho da casa extra", kind: "produto" as const, description: "Pote extra do molho artesanal da casa.", priceCents: 500, unit: "pote", availability: "disponivel" as const, stockQuantity: 40, category: "Acompanhamentos", sortOrder: 11, tags: ["da casa"] },
  { name: "Milkshake de doce de leite", kind: "produto" as const, description: "Milkshake cremoso com doce de leite artesanal.", priceCents: 2200, unit: "400 ml", availability: "disponivel" as const, stockQuantity: 12, category: "Bebidas e doces", sortOrder: 20 },
];

export async function seedDemo(ctx: MutationCtx): Promise<Id<"businesses">> {
  {
    const existing = await ctx.db
      .query("businesses")
      .withIndex("by_slug", (q) => q.eq("slug", DEMO_SLUG))
      .unique();
    if (existing) {
      const id = existing._id;
      // Biblioteca por visitante: o que os convidados subiram sai com o arquivo; a mídia da equipe fica.
      const media = await ctx.db
        .query("media")
        .withIndex("by_business", (q) => q.eq("businessId", id))
        .collect();
      for (const m of media.filter((row) => row.uploaderUserId)) {
        if (m.storageId) await ctx.storage.delete(m.storageId).catch(() => undefined);
        await ctx.db.delete(m._id);
      }
      // JPEGs gerados ao aprovar posts (inclusive os dos convidados) também liberam o storage.
      const posts = await ctx.db
        .query("posts")
        .withIndex("by_business", (q) => q.eq("businessId", id))
        .collect();
      for (const p of posts) for (const sid of p.slideImages ?? []) await ctx.storage.delete(sid).catch(() => undefined);
      const stories = await ctx.db
        .query("stories")
        .withIndex("by_business", (q) => q.eq("businessId", id))
        .collect();
      for (const s of stories) if (s.image) await ctx.storage.delete(s.image).catch(() => undefined);
      for (const table of DEMO_TABLES) {
        const rows = await ctx.db
          .query(table)
          .withIndex("by_business", (q) => q.eq("businessId", id))
          .collect();
        for (const row of rows) {
          // Dado real (pesquisa do Theo, coleta por API, medição da Vera) sobrevive ao reset: só o exemplo
          // e o que os convidados fizeram são recriados.
          if (keepOnReset(table, row)) {
            if (table === "creators") await ctx.db.patch(row._id as Id<"creators">, { status: "sugerido", brief: undefined });
            continue;
          }
          await ctx.db.delete(row._id);
        }
      }
      // Ravi Close: as tabelas do comércio não têm índice "by_business" simples — cada uma sai pela
      // varredura do próprio índice de tenant. Pedidos/conversas da demo são todos de exemplo: nada fica.
      // (priceCache é cache global de cotação, sem businessId: não entra aqui.)
      for (const row of await ctx.db.query("catalogItems").withIndex("by_business_updated", (q) => q.eq("businessId", id)).collect()) await ctx.db.delete(row._id);
      for (const row of await ctx.db.query("catalogEvents").withIndex("by_business_day", (q) => q.eq("businessId", id)).collect()) await ctx.db.delete(row._id);
      for (const row of await ctx.db.query("salesOrders").withIndex("by_business_created", (q) => q.eq("businessId", id)).collect()) await ctx.db.delete(row._id);
      for (const row of await ctx.db.query("salesOrderEvents").withIndex("by_business_at", (q) => q.eq("businessId", id)).collect()) await ctx.db.delete(row._id);
      for (const row of await ctx.db.query("salesConversations").withIndex("by_business_updated", (q) => q.eq("businessId", id)).collect()) await ctx.db.delete(row._id);
      for (const row of await ctx.db.query("salesMessages").withIndex("by_business_created", (q) => q.eq("businessId", id)).collect()) await ctx.db.delete(row._id);
      // Conversas do copiloto dos convidados também saem (são só da demo).
      const threads = await ctx.db
        .query("chatThreads")
        .withIndex("by_business", (q) => q.eq("businessId", id))
        .collect();
      for (const t of threads) {
        const msgs = await ctx.db
          .query("chatMessages")
          .withIndex("by_thread", (q) => q.eq("threadId", t._id))
          .collect();
        for (const m of msgs) await ctx.db.delete(m._id);
        await ctx.db.delete(t._id);
      }
      // A biblioteca da equipe, as chaves coladas e as memberships dos convidados ficam: o documento do
      // negócio é reescrito no lugar, então o _id (partição de tudo isso) não muda.
    }

    const now = Date.now();
    const fields = {
      slug: DEMO_SLUG,
      isDemo: true,
      // Página pública /n/bora-comer no ar desde o começo (mostra o GEO/AEO na demo; fora do sitemap e com noindex).
      publicSlug: DEMO_SLUG,
      publicPageActive: true,
      // Vitrine do Ravi Close /loja/bora-comer também no ar: namespace próprio, independente da página /n/.
      storeSlug: DEMO_SLUG,
      storeActive: true,
      // Carteira FICTÍCIA de devnet: a demo vende de verdade, mas em SOL de teste que não vale nada.
      salesWallet: {
        address: "Gv7kWrFVQULt5Uze8earpV751Gqo5UoyHwMjTHvG7by7",
        cluster: "devnet" as const,
        connectedBy: "manual" as const,
        token: "SOL" as const,
        updatedAt: now,
      },
      createdAt: now,
      name: "Bora Comer",
      niche: "hamburgueria artesanal",
      city: "Curitiba, PR",
      neighborhood: "Mercês",
      latitude: -25.4284,
      longitude: -49.2933,
      audience: "Jovens adultos de 20 a 35 anos do Mercês e Bom Retiro, que pedem delivery na sexta e saem com amigos no sábado",
      tone: "Descontraído, curitibano, bem-humorado sem ser forçado; fala 'piá' de vez em quando",
      menuHighlights: ["Smash duplo", "Burger de costela", "Batata rústica", "Milkshake de doce de leite", "Pão brioche da casa"],
      ctas: { whatsapp: "+55 41 99999-0000", ifood: "https://www.ifood.com.br/", instagram: "@boracomer.demo" },
      goal: "Aumentar pedidos diretos pelo WhatsApp (sem comissão) e subir a nota do iFood para 4,5",
    };
    let businessId: Id<"businesses">;
    if (existing) {
      await ctx.db.replace(existing._id, { ...fields, placeId: existing.placeId, autoPublish: existing.autoPublish });
      businessId = existing._id;
    } else {
      businessId = await ctx.db.insert("businesses", fields);
    }
    // Personagem exemplo (influencer digital da casa) para a aba Personagem e os Reels.
    await ctx.scheduler.runAfter(0, internal.characters.seedDemo, { businessId });

    const signalIds = new Map<string, Id<"signals">>();
    for (const r of OWN_REVIEWS) {
      const signalId = await ctx.db.insert("signals", {
        businessId,
        source: r.source,
        kind: r.kind ?? "review",
        author: pseudonymize(`seed-${r.daysAgo}-${r.text.slice(0, 12)}`),
        rating: r.rating,
        text: r.text,
        date: now - r.daysAgo * DAY - Math.floor((r.text.length % 10) * 3600000),
        analyzed: false,
        collectedVia: "seed",
      });
      signalIds.set(r.text, signalId);
    }

    // Concorrentes reais preservados (Firecrawl/Places/manual): com 3+, os de exemplo nem são criados.
    const keptCompetitors = await ctx.db
      .query("competitors")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    for (const c of hasEnoughRealCompetitors(keptCompetitors) ? [] : COMPETITORS) {
      const competitorId: Id<"competitors"> = await ctx.db.insert("competitors", {
        businessId,
        name: c.name,
        neighborhood: c.neighborhood,
        rating: c.rating,
        reviewCount: c.reviewCount,
        postsPerWeek: c.postsPerWeek,
        topFormats: c.topFormats,
        strengths: c.strengths,
        notes: c.notes,
        origin: "seed",
        sources: [],
        updatedAt: now,
      });
      for (const [i, r] of c.reviews.entries()) {
        await ctx.db.insert("signals", {
          businessId,
          competitorId,
          source: "google",
          kind: "review",
          author: pseudonymize(`${c.name}-${i}`),
          rating: r.rating,
          text: r.text,
          date: now - (i + 1) * 4 * DAY,
          analyzed: false,
          collectedVia: "seed",
        });
      }
    }
    // Base de conhecimento do dono (o que os agentes podem afirmar).
    const knowledge: Array<{ kind: "oferta" | "fato" | "nao_fazer" | "historia"; text: string }> = [
      { kind: "oferta", text: "Terça do smash: smash duplo + batata rústica por R$ 39, só pelo WhatsApp" },
      { kind: "fato", text: "Horário de funcionamento: terça a domingo, 18h às 23h30; sábado e domingo também no almoço, 11h30 a 15h" },
      { kind: "fato", text: "Endereço: Praça 29 de Março, 120, Mercês, Curitiba" },
      { kind: "fato", text: "Política de entrega: retirada no balcão e entrega por apps parceiros; o prazo depende do app" },
      { kind: "fato", text: "Pão brioche feito na casa todo dia; carne moída na hora" },
      { kind: "fato", text: "Tem 1 burger vegetariano (grão-de-bico), que esgota cedo no fim de semana" },
      { kind: "nao_fazer", text: "Não prometer tempo de entrega. O delivery é por app terceirizado" },
      { kind: "nao_fazer", text: "Não falar mal de concorrentes nem de outros bairros" },
      { kind: "historia", text: "Começou em 2022 como food truck na Praça 29 de Março, no Mercês" },
    ];
    for (const k of knowledge) await ctx.db.insert("knowledge", { businessId, ...k, createdAt: now });

    // Catálogo vivo usado pelo Ravi Close: fatos comerciais atuais, separados das promessas de marketing.
    for (const item of CLOSE_DEMO_CATALOG) {
      await ctx.db.insert("catalogItems", {
        businessId,
        ...item,
        currency: "BRL",
        source: "seed",
        active: true,
        createdAt: now,
        updatedAt: now,
      });
    }

    // Histórico de posts já publicados, com métricas, para o loop de aprendizado ter base desde o início.
    const HISTORY = [
      {
        title: "Smash na chapa (bastidor)",
        format: "reel" as const,
        audio: "original" as const,
        origin: "manual" as const,
        hook: "Escuta esse barulho 🔊",
        hour: 18,
        daysAgo: 6,
      },
      {
        title: "Cardápio da semana",
        format: "carrossel" as const,
        audio: "royalty_free" as const,
        origin: "manual" as const,
        hook: "Novidades no cardápio desta semana, vem conferir tudo o que preparamos",
        hour: 15,
        daysAgo: 9,
      },
      {
        title: "Dia do pagamento",
        format: "reel" as const,
        audio: "em_alta" as const,
        origin: "tendencia" as const,
        hook: "Caiu o salário?",
        hour: 19,
        daysAgo: 12,
      },
      {
        title: "Foto do combo",
        format: "foto" as const,
        audio: "royalty_free" as const,
        origin: "manual" as const,
        hook: "Combo completo para você aproveitar com quem você ama",
        hour: 10,
        daysAgo: 15,
      },
      {
        title: "Resposta à reclamação de batata",
        format: "reel" as const,
        audio: "original" as const,
        origin: "insight" as const,
        hook: "Batata murcha? Nunca mais",
        hour: 18,
        daysAgo: 20,
      },
      {
        title: "Milkshake de doce de leite",
        format: "carrossel" as const,
        audio: "original" as const,
        origin: "manual" as const,
        hook: "Doce de leite de verdade",
        hour: 12,
        daysAgo: 24,
      },
    ];
    for (const h of HISTORY) {
      const day = new Date(now - h.daysAgo * DAY - 3 * 3600000);
      const at = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), h.hour + 3, 0, 0);
      const takes = h.format === "foto" ? 1 : 4;
      const metrics = simulateMetrics({
        id: `hist-${h.title}`,
        format: h.format,
        audioKind: h.audio,
        origin: h.origin,
        ctaChannel: "whatsapp",
        hook: h.hook,
        scheduledFor: at,
        takes,
      });
      await ctx.db.insert("posts", {
        businessId,
        origin: h.origin,
        title: h.title,
        format: h.format,
        hook: h.hook,
        takes: [],
        caption: "(post anterior, do histórico de demonstração)",
        hashtags: [],
        cta: { channel: "whatsapp", text: "Peça pelo WhatsApp" },
        audio: {
          kind: h.audio,
          name: h.audio === "original" ? "Som original" : h.audio === "em_alta" ? "Áudio em alta" : "Música de banco",
        },
        scheduledFor: at,
        rationale: "Histórico de demonstração",
        status: "publicado",
        render: { status: "preview" },
        publishedAt: at,
        publishMode: "simulado",
        metrics: { source: "simulado", ...metrics, collectedAt: at + DAY },
        createdAt: at,
      });
    }
    await seedExampleWorkOrder(ctx, businessId, now, signalIds);
    // Pilares que dependem de chave/medição não abrem vazios na demo: uma medição da Vera e 3 criadores,
    // ambos rotulados "exemplo". Posts NÃO entram.
    // Medição real da Vera ou criadores reais (Firecrawl) preservados no reset dispensam o exemplo.
    const keptRuns = await ctx.db
      .query("visibilityRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    if (!keptRuns.length) await ctx.db.insert("visibilityRuns", exampleVisibilityRun(businessId, fields, COMPETITORS, now - DAY));
    const keptCreators = await ctx.db
      .query("creators")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    if (!keptCreators.length) for (const c of exampleCreators(businessId, now)) await ctx.db.insert("creators", c);
    await seedStockMedia(ctx, businessId, now);
    await linkDemoCatalogImages(ctx, businessId);
    return businessId;
  }
}

/**
 * Biblioteca da demo não abre vazia: fotos/vídeos REAIS de banco de imagens aberto (public/demo-media,
 * créditos no CREDITS.md), rotulados "Banco de imagens (exemplo)". Sem `uploaderUserId` = visíveis a
 * todos, como a mídia da equipe. Idempotente por `publicPath`: o reset não duplica nem reanalisa (cada
 * análise custa uma chamada do Gemini); só reagenda o que ficou em erro.
 */
async function seedStockMedia(ctx: MutationCtx, businessId: Id<"businesses">, now: number) {
  const existing = await ctx.db
    .query("media")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  for (const [i, item] of DEMO_MEDIA.entries()) {
    const publicPath = demoMediaPath(item.file);
    const row = existing.find((m) => m.publicPath === publicPath && !m.uploaderUserId);
    if (row) {
      if (row.status === "erro") {
        await ctx.db.patch(row._id, { status: "pendente", error: undefined });
        await ctx.scheduler.runAfter(0, internal.media.analyze, { mediaId: row._id });
      }
      continue;
    }
    const mediaId = await ctx.db.insert("media", {
      businessId,
      publicPath,
      filename: item.file,
      contentType: item.contentType,
      kind: item.kind,
      durationSec: item.durationSec,
      status: "pendente",
      description: stockDescription(item.description),
      tags: item.tags,
      dishes: item.dishes,
      // Ordem estável na biblioteca (lista por createdAt desc): o primeiro do catálogo aparece primeiro.
      createdAt: now - (i + 1) * 60000,
    });
    await ctx.scheduler.runAfter(0, internal.media.analyze, { mediaId });
  }
}

/**
 * OS de exemplo já feita, com o resultado já calculado (rotulado "exemplo"): mostra o ciclo
 * ação → ordem de serviço → reavaliação sem esperar uma semana. Os números são de exemplo (as
 * avaliações sintéticas só ganham tema depois que a Lia as analisa), então o resultado fica fixo.
 */
async function seedExampleWorkOrder(ctx: MutationCtx, businessId: Id<"businesses">, now: number, signalIds: Map<string, Id<"signals">>) {
  const createdAt = now - 10 * DAY;
  const doneAt = now - 8 * DAY;
  const baseline = { from: createdAt - 30 * DAY, to: createdAt, reviews: 14, mentions: 8, complaints: 6, includesExamples: true };
  const after = { from: doneAt, to: now, reviews: 9, mentions: 4, complaints: 1 };
  const v = verdict(baseline, after, "embalagem");
  const evidenceText = OWN_REVIEWS.find((r) => r.daysAgo === 14 && /embalagem/i.test(r.text))!;
  const evidenceId = signalIds.get(evidenceText.text);
  await ctx.db.insert("workOrders", {
    businessId,
    number: 1,
    title: "Trocar a embalagem da batata (chega murcha no delivery)",
    detail: "Testar embalagem com respiro para a batata rústica e separar o molho em pote fechado.",
    steps: [
      { text: "Comprar 1 lote da embalagem com respiro", done: true },
      { text: "Separar o molho em pote com tampa", done: true },
      { text: "Avisar a equipe do jantar da mudança", done: true },
    ],
    owner: "cozinha",
    shift: "jantar",
    dueAt: endOfDayBrt(createdAt + 3 * DAY),
    theme: "embalagem",
    evidence: evidenceId
      ? [{ signalId: evidenceId, source: evidenceText.source, rating: evidenceText.rating, excerpt: excerptOf(evidenceText.text) }]
      : [],
    why: "6 de 14 avaliações antes da mudança reclamavam da embalagem (exemplo)",
    status: "feita",
    history: [
      { status: "aberta", at: createdAt },
      { status: "em_andamento", at: createdAt + DAY },
      { status: "feita", at: doneAt },
    ],
    doneAt,
    reevaluateDays: 7,
    baseline,
    result: {
      ...after,
      verdict: v,
      summary: summaryText("embalagem", baseline, after, v),
      includesExamples: true,
      at: now - 1 * DAY,
    },
    retries: 0,
    example: true,
    createdAt,
  });
}
