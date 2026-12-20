// Base de conhecimento do dono: o que os agentes podem afirmar, ofertas vigentes e o que nunca dizer.
import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { docMutation, tenantMutation, tenantQuery } from "./lib/tenancy";

const kind = v.union(v.literal("oferta"), v.literal("fato"), v.literal("nao_fazer"), v.literal("historia"));

export async function listKnowledge(ctx: Pick<QueryCtx, "db">, businessId: Id<"businesses">) {
  return ctx.db
    .query("knowledge")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
}

/** Tira um item da base sem apagar o histórico (mesmo arquivo do perfil revisado). Quem chama já conferiu o acesso. */
export async function archiveKnowledge(ctx: MutationCtx, row: Doc<"knowledge">, reason: string): Promise<void> {
  await ctx.db.insert("knowledgeArchive", {
    businessId: row.businessId,
    kind: row.kind,
    text: row.text,
    ...(row.audience ? { audience: row.audience } : {}),
    createdAt: row.createdAt,
    endedAt: Date.now(),
    reason,
  });
  await ctx.db.delete(row._id);
}

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => listKnowledge(ctx, businessId),
});

export const add = tenantMutation({
  perm: "conhecimento_editar",
  // W11: `audience` opcional ("atendimento" = regra interna, fora da página pública e dos posts).
  args: { kind, text: v.string(), audience: v.optional(v.union(v.literal("publico"), v.literal("atendimento"))) },
  handler: async (ctx, { businessId, kind, text, audience }) => {
    const clean = corta(text.trim(), 240);
    if (!clean) return;
    const count = (await listKnowledge(ctx, businessId)).length;
    if (count >= 40) throw new ConvexError("Limite de 40 itens na base de conhecimento.");
    await ctx.db.insert("knowledge", { businessId, kind, text: clean, ...(audience ? { audience } : {}), createdAt: Date.now() });
  },
});

const OPERATIONAL_FACTS = {
  hours: { prefix: "Horário de funcionamento:", label: "horário", hourLike: true },
  address: { prefix: "Endereço:", label: "endereço" },
  phone: { prefix: "Telefone:", label: "telefone" },
  site: { prefix: "Site oficial:", label: "site" },
  exchange: { prefix: "Política de troca:", label: "troca" },
  delivery: { prefix: "Política de entrega:", label: "entrega" },
  cancellation: { prefix: "Política de cancelamento:", label: "cancelamento" },
} as const;

type OperationalFactKey = keyof typeof OPERATIONAL_FACTS;
const HOURS_TEXT_RE = /\b(hor[aá]rio|abre|abrimos|aberto|funciona|funcionamos|fecha|fechamos)\b/i;

function cleanOperationalText(value: string | undefined, label: string): string | undefined {
  if (value === undefined) return undefined;
  const clean = value.replace(/\s+/g, " ").trim().slice(0, label === "horário" ? 170 : 190);
  return clean || "";
}

/** Perguntas do dia a dia viram fatos canônicos públicos. Salvar tudo de uma vez evita formulário técnico e duplicidade. */
export const saveOperationalFacts = tenantMutation({
  perm: "conhecimento_editar",
  args: {
    hours: v.optional(v.string()),
    address: v.optional(v.string()),
    phone: v.optional(v.string()),
    site: v.optional(v.string()),
    exchange: v.optional(v.string()),
    delivery: v.optional(v.string()),
    cancellation: v.optional(v.string()),
  },
  handler: async (ctx, { businessId, ...input }) => {
    const rows = await listKnowledge(ctx, businessId);
    let changed = 0;
    for (const key of Object.keys(OPERATIONAL_FACTS) as OperationalFactKey[]) {
      if (!(key in input)) continue;
      const spec = OPERATIONAL_FACTS[key];
      let value = cleanOperationalText(input[key], spec.label);
      if (value) {
        if (key === "phone" && value.replace(/\D/g, "").length < 8) throw new ConvexError("Telefone muito curto. Inclua DDD.");
        if (key === "site") {
          if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
          try {
            const url = new URL(value);
            if (!url.hostname.includes(".")) throw new Error("host");
            value = url.origin + url.pathname.replace(/\/$/, "") + url.search;
          } catch {
            throw new ConvexError("Site inválido. Use um endereço como www.exemplo.com.br.");
          }
        }
      }

      const matches = rows.filter((row) => {
        if (row.kind !== "fato") return false;
        if ("hourLike" in spec) return HOURS_TEXT_RE.test(row.text) || row.text.toLowerCase().startsWith(spec.prefix.toLowerCase());
        return row.text.toLowerCase().startsWith(spec.prefix.toLowerCase());
      });
      const nextText = value ? `${spec.prefix} ${value}` : "";
      const already = matches.length === 1 && matches[0].text === nextText;
      if (already) continue;
      for (const row of matches) {
        await archiveKnowledge(ctx, row, "substituído pelas informações do cliente");
        changed += 1;
      }
      if (nextText) {
        const count = (await listKnowledge(ctx, businessId)).length;
        if (count >= 40) throw new ConvexError("Limite de 40 itens na base de conhecimento.");
        await ctx.db.insert("knowledge", { businessId, kind: "fato", text: corta(nextText, 240), audience: "publico", createdAt: Date.now() });
        changed += 1;
      }
    }
    return { changed };
  },
});

export const remove = docMutation(
  "knowledge",
  "id",
)({
  perm: "conhecimento_editar",
  args: {},
  handler: async (ctx, { id }) => {
    await ctx.db.delete(id);
  },
});
