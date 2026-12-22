// Conta para quem analisa o app na Meta: entra por e-mail e senha e já encontra uma loja de teste com plano,
// sem depender do código por e-mail. Criar ou atualizar (a senha vem da variável REVISAO_SENHA):
//   npx convex run revisao:prepararConta
import { createAccount, modifyAccountCredentials, retrieveAccount } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { REVISAO_EMAIL } from "../lib/demo-login";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { secretFor } from "./ingest/credentials";
import { cipherContext } from "./integrations";
import { encryptSecret, last4 } from "./lib/crypto";
import { DIA_MS, somarDias } from "./lib/acesso";
import { normalizePhone } from "./lib/permissions";

const LOJA = "Loja de Teste do Ravi";
const DIAS = 365;

export const prepararConta = internalAction({
  args: {},
  handler: async (ctx): Promise<{ conta: "criada" | "senha atualizada"; negocio: string }> => {
    const secret = process.env.REVISAO_SENHA?.trim();
    if (!secret || secret.length < 12) throw new ConvexError("Defina REVISAO_SENHA (12 caracteres ou mais) no Convex.");
    const account = { id: REVISAO_EMAIL, secret };
    let conta: "criada" | "senha atualizada";
    try {
      await retrieveAccount(ctx, { provider: "password", account: { id: REVISAO_EMAIL } });
      await modifyAccountCredentials(ctx, { provider: "password", account });
      conta = "senha atualizada";
    } catch {
      await createAccount(ctx, {
        provider: "password",
        account,
        profile: { email: REVISAO_EMAIL, name: "Meta App Review" },
        shouldLinkViaEmail: false,
        shouldLinkViaPhone: false,
      });
      conta = "criada";
    }
    const negocio: string = await ctx.runMutation(internal.revisao.garantirLoja, {});
    return { conta, negocio };
  },
});

/** A loja de teste do revisor, com plano Premium. Sem Instagram: conectar é justamente o que a Meta testa. */
export const garantirLoja = internalMutation({
  args: {},
  handler: async (ctx): Promise<string> => {
    const user = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", REVISAO_EMAIL))
      .first();
    if (!user) throw new ConvexError("Conta de revisão não encontrada.");
    const agora = Date.now();
    const membro = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    let businessId: Id<"businesses">;
    if (membro) businessId = membro.businessId;
    else {
      businessId = await ctx.db.insert("businesses", {
        slug: `loja-de-teste-${Math.random().toString(36).slice(2, 7)}`,
        name: LOJA,
        niche: "Loja de presentes",
        city: "São Paulo",
        neighborhood: "Centro",
        latitude: -23.55,
        longitude: -46.63,
        audience: "Moradores do bairro",
        tone: "Próximo, simples e simpático",
        menuHighlights: [],
        ctas: {},
        goal: "Ser mais lembrado no bairro e receber mais pedidos diretos",
        isDemo: false,
        createdBy: user._id,
        createdAt: agora,
      });
      await ctx.db.insert("memberships", { userId: user._id, businessId, role: "dono", createdAt: agora });
    }
    const loja = (await ctx.db.get(businessId))!;
    const ate = loja.acesso?.at(-1)?.ate ?? 0;
    if (ate < agora + 90 * DIA_MS) {
      await ctx.db.patch(businessId, { acesso: somarDias(loja.acesso, "premium", DIAS) });
      await ctx.db.insert("accessGrants", { businessId, at: agora, plano: "premium", dias: DIAS, via: "manual", nota: "análise da Meta" });
    }
    return loja.slug;
  },
});

/**
 * Leva a conexão do Instagram de um negócio para outro (mesma conta, chave cifrada de novo para o destino),
 * sem a chave sair do servidor. Uso: religar a demo depois de conectar o @ dela pela loja de teste.
 *   npx convex run revisao:copiarInstagram '{"de":"loja-de-teste-k9n5d","para":"bora-comer"}'
 */
export const copiarInstagram = internalAction({
  args: { de: v.string(), para: v.string() },
  handler: async (ctx, { de, para }): Promise<string[]> => {
    const { origem, destino, rows } = await ctx.runQuery(internal.revisao.linhasInstagram, { de, para });
    const copiadas: string[] = [];
    for (const row of rows) {
      if (row.provider !== "instagram" && row.provider !== "instagram_fb") continue;
      const segredo = await secretFor(rows, origem, row.provider);
      if (!segredo) continue;
      const enc = await encryptSecret(segredo, process.env.INTEGRATIONS_KEY, cipherContext(destino._id, row.provider));
      await ctx.runMutation(internal.integrations.upsertCredential, {
        businessId: destino._id,
        provider: row.provider,
        sealed: { ...enc, last4: last4(segredo) },
        config: row.config,
        status: "ok",
      });
      copiadas.push(`${row.provider} @${row.config?.igUsername ?? "?"}`);
    }
    if (!copiadas.length) throw new ConvexError("A origem não tem Instagram conectado.");
    return copiadas;
  },
});

export const linhasInstagram = internalQuery({
  args: { de: v.string(), para: v.string() },
  handler: async (ctx, { de, para }) => {
    const porSlug = async (slug: string) => {
      const b = await ctx.db
        .query("businesses")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .first();
      if (!b) throw new ConvexError(`Negócio ${slug} não encontrado.`);
      return b;
    };
    const origem = await porSlug(de);
    const destino = await porSlug(para);
    const todas = await ctx.db
      .query("integrations")
      .withIndex("by_business", (q) => q.eq("businessId", origem._id))
      .collect();
    const rows = todas.filter((r) => (r.provider === "instagram" || r.provider === "instagram_fb") && r.cipherText);
    return {
      origem: { _id: origem._id, slug: origem.slug, isDemo: origem.isDemo },
      destino: { _id: destino._id },
      rows,
    };
  },
});

/**
 * WhatsApp de quem demonstra o app para a análise: o número passa a falar com a loja de teste.
 *   npx convex run revisao:ligarWhatsApp '{"telefone":"11 99999-0000"}'
 */
export const ligarWhatsApp = internalMutation({
  args: { telefone: v.string() },
  handler: async (ctx, { telefone }): Promise<string> => {
    const phone = normalizePhone(telefone);
    if (!phone) throw new ConvexError("Telefone inválido.");
    const user = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", REVISAO_EMAIL))
      .first();
    if (!user) throw new ConvexError("Conta de revisão não encontrada.");
    const membro = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    if (!membro) throw new ConvexError("A conta de revisão ainda não tem loja.");
    const outros = await ctx.db
      .query("memberships")
      .withIndex("by_phone", (q) => q.eq("phone", phone))
      .collect();
    if (outros.some((m) => m._id !== membro._id)) throw new ConvexError("Este número já fala com outro negócio.");
    await ctx.db.patch(membro._id, { phone });
    return `${phone.slice(0, 4)}…${phone.slice(-4)}`;
  },
});
