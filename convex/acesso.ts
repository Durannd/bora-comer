// Acesso pago ou de teste: resgate de código pelo dono e as operações da equipe. Ainda sem cobrança no site.
//
// Só a equipe roda os comandos abaixo (são funções internas; em produção, acrescente --prod):
//   Criar código (aparece uma vez só, o banco guarda apenas o hash):
//     npx convex run acesso:criarCodigo '{"plano":"premium","dias":30,"maxUsos":1,"validadeDias":90,"nota":"teste da Ana"}'
//   Desativar código (quem já resgatou continua com o acesso):
//     npx convex run acesso:desativarCodigo '{"codigo":"RAVI-XXXX-XXXX-XXXX"}'     ou '{"id":"<id devolvido na criação>"}'
//   Achar o negócio (pelo e-mail de alguém da equipe dele, ou todos sem filtro):
//     npx convex run acesso:negocios '{"email":"pessoa@exemplo.com"}'
//   Liberar plano (negocio = slug ou id). Soma ao que já existe; com "substituir":true o prazo passa a contar de
//   hoje e o anterior é descartado ("dias":0 encerra o acesso):
//     npx convex run acesso:liberar '{"negocio":"doces-da-ana-x1y2z","plano":"basico","dias":30,"nota":"pagou no Pix"}'
//   Cortesia para quem já usa (sem "aplicar":true, só mostra quem receberia):
//     npx convex run acesso:cortesia '{"dias":30}'
//     npx convex run acesso:cortesia '{"dias":30,"aplicar":true}'
//   Ligar a trava, DEPOIS das cortesias (remover a variável desliga):
//     npx convex env set ACESSO_EXIGE_PLANO true
import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { DIA_MS, periodoAtual, planoEmVigor, resumoAcesso, somarDias } from "./lib/acesso";
import { semPersonagem, semPostNoMes, usoDePosts, usoDeStories } from "./lib/limites";
import { hashLinkCode } from "./lib/messaging/telegram";
import { recursoDoPlano, type Plano } from "./lib/planos";
import { tenantMutation, tenantQuery } from "./lib/tenancy";
import { planoValidator } from "./schema";

// Sem 0/O e 1/I: ninguém confunde ao digitar. 32 letras e 12 posições = 60 bits de sorteio.
const LETRAS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const TENTATIVAS = { max: 5, janelaMs: 15 * 60000 };
const MAX_DIAS = 730;

/** Maiúsculas, espaços e hífens não contam. */
const limpar = (codigo: string) => corta(codigo, 60).toUpperCase().replace(/[\s-]/g, "");
const hashDe = (codigo: string) => hashLinkCode(limpar(codigo));

function novoCodigo(): string {
  const letras = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => LETRAS[b % LETRAS.length]).join("");
  return `RAVI-${letras.slice(0, 4)}-${letras.slice(4, 8)}-${letras.slice(8)}`;
}

function conferirInteiro(nome: string, valor: number, min: number, max: number) {
  if (!Number.isInteger(valor) || valor < min || valor > max) throw new ConvexError(`${nome}: use um número inteiro de ${min} a ${max}.`);
}

async function conceder(
  ctx: MutationCtx,
  business: Doc<"businesses">,
  grant: { plano: Plano; dias: number; via: "codigo" | "manual" | "cortesia"; codeId?: Id<"accessCodes">; userId?: Id<"users">; nota?: string },
  substituir = false,
) {
  const acesso = somarDias(substituir ? undefined : business.acesso, grant.plano, grant.dias);
  await ctx.db.patch(business._id, { acesso });
  await ctx.db.insert("accessGrants", { businessId: business._id, at: Date.now(), ...grant });
  return acesso;
}

// ---------- Dono (funciona sem plano ativo) ----------

const NAO_VALE = "Este código não vale. Confira as letras ou peça outro.";

export type Resgate = { ok: true; plano: Plano; ate: number } | { ok: false; motivo: string };

/**
 * Resgata um código para este negócio. Tudo numa transação: dois resgates ao mesmo tempo disputam a mesma linha
 * do código e o segundo já vê o uso do primeiro. Erro volta como valor (lançar desfaria a contagem de tentativas)
 * e a resposta é a mesma para código que não existe, vencido, desativado ou esgotado.
 */
export const resgatar = tenantMutation({
  perm: "plano_gerir",
  semPlano: true,
  args: { codigo: v.string() },
  handler: async (ctx, { businessId, codigo }): Promise<Resgate> => {
    const { userId, business } = ctx.tenant;
    if (business.isDemo) return { ok: false, motivo: "O negócio de exemplo não usa código." };
    const agora = Date.now();
    const erros = await ctx.db
      .query("accessAttempts")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const recentes = erros.filter((e) => e.at > agora - TENTATIVAS.janelaMs);
    if (recentes.length >= TENTATIVAS.max) return { ok: false, motivo: "Foram muitas tentativas. Espere 15 minutos e tente de novo." };

    const code = await ctx.db
      .query("accessCodes")
      .withIndex("by_hash", (q) => q.eq("hash", hashDe(codigo)))
      .unique();
    // Um uso por negócio E por pessoa: um código não libera os outros negócios do mesmo dono.
    const jaUsou =
      code &&
      ((await ctx.db
        .query("accessGrants")
        .withIndex("by_code_business", (q) => q.eq("codeId", code._id).eq("businessId", businessId))
        .first()) ??
        (await ctx.db
          .query("accessGrants")
          .withIndex("by_code_user", (q) => q.eq("codeId", code._id).eq("userId", userId))
          .first()));
    if (jaUsou) return { ok: false, motivo: "Você já usou este código. Cada código vale uma vez, para um negócio." };
    if (!code || !code.ativo || code.validoAte <= agora || code.usos >= code.maxUsos) {
      for (const e of erros) if (!recentes.includes(e)) await ctx.db.delete(e._id);
      await ctx.db.insert("accessAttempts", { userId, at: agora });
      return { ok: false, motivo: NAO_VALE };
    }
    await ctx.db.patch(code._id, { usos: code.usos + 1 });
    const acesso = await conceder(ctx, business, { plano: code.plano, dias: code.dias, via: "codigo", codeId: code._id, userId });
    return { ok: true, plano: code.plano, ate: acesso.at(-1)!.ate };
  },
});

/** Quanto do plano já foi usado neste mês (Ajustes). */
export const usoDoMes = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }): Promise<{ posts: number; limite: number; stories: number; limiteStories: number } | null> => {
    const plano = planoEmVigor(ctx.tenant.business);
    const { limite } = recursoDoPlano(plano, "posts");
    const { limite: limiteStories } = recursoDoPlano(plano, "stories");
    if (limite === null || limiteStories === null) return null;
    return { posts: (await usoDePosts(ctx, businessId)).aprovados, limite, stories: (await usoDeStories(ctx, businessId)).aprovados, limiteStories };
  },
});

/** Antes de gastar IA num post novo: cabe no mês? O personagem entra? */
export const paraCriar = internalQuery({
  args: { businessId: v.id("businesses"), reel: v.boolean() },
  handler: async (ctx, { businessId, reel }): Promise<{ semVaga: string | null; semReel: boolean; semPersonagem: string | null }> => {
    const business = await ctx.db.get(businessId);
    if (!business) throw new ConvexError("Negócio não encontrado.");
    return {
      semVaga: await semPostNoMes(ctx, business, { reel, criar: true }),
      semReel: (await semPostNoMes(ctx, business, { reel: true })) !== null,
      semPersonagem: semPersonagem(business),
    };
  },
});

/** A tela sem plano oferece desconectar o Instagram (a política de privacidade promete isso). */
export const instagramConectado = tenantQuery({
  perm: "integracoes_gerir",
  semPlano: true,
  args: {},
  handler: async (ctx, { businessId }): Promise<boolean> => {
    const row = await ctx.db
      .query("integrations")
      .withIndex("by_business_provider", (q) => q.eq("businessId", businessId).eq("provider", "instagram"))
      .unique();
    return row !== null;
  },
});

// ---------- Equipe do Ravi (npx convex run) ----------

export const criarCodigo = internalMutation({
  args: {
    plano: planoValidator,
    dias: v.number(),
    maxUsos: v.optional(v.number()),
    validadeDias: v.optional(v.number()),
    nota: v.optional(v.string()),
  },
  handler: async (ctx, { plano, dias, maxUsos = 1, validadeDias = 90, nota }) => {
    conferirInteiro("dias", dias, 1, MAX_DIAS);
    conferirInteiro("maxUsos", maxUsos, 1, 1000);
    conferirInteiro("validadeDias", validadeDias, 1, MAX_DIAS);
    const codigo = novoCodigo();
    const criadoEm = Date.now();
    const validoAte = criadoEm + validadeDias * DIA_MS;
    const id = await ctx.db.insert("accessCodes", {
      hash: hashDe(codigo),
      final: codigo.slice(-4),
      plano,
      dias,
      maxUsos,
      usos: 0,
      validoAte,
      ativo: true,
      ...(nota ? { nota: corta(nota, 200) } : {}),
      criadoEm,
    });
    return { codigo, id, plano, dias, maxUsos, resgatarAte: new Date(validoAte).toISOString() };
  },
});

export const desativarCodigo = internalMutation({
  args: { codigo: v.optional(v.string()), id: v.optional(v.id("accessCodes")) },
  handler: async (ctx, { codigo, id }) => {
    const code = id
      ? await ctx.db.get(id)
      : await ctx.db
          .query("accessCodes")
          .withIndex("by_hash", (q) => q.eq("hash", hashDe(codigo ?? "")))
          .unique();
    if (!code) throw new ConvexError("Código não encontrado.");
    await ctx.db.patch(code._id, { ativo: false });
    return { id: code._id, final: code.final, usos: code.usos, ativo: false };
  },
});

const emDia = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

export const negocios = internalQuery({
  args: { email: v.optional(v.string()) },
  handler: async (ctx, { email }) => {
    let rows: Doc<"businesses">[];
    if (email) {
      const user = await ctx.db
        .query("users")
        .withIndex("email", (q) => q.eq("email", email.trim().toLowerCase()))
        .first();
      const memberships = user
        ? await ctx.db
            .query("memberships")
            .withIndex("by_user", (q) => q.eq("userId", user._id))
            .collect()
        : [];
      rows = (await Promise.all(memberships.map((m) => ctx.db.get(m.businessId)))).filter((b) => b !== null);
    } else rows = await ctx.db.query("businesses").collect();
    return rows
      .filter((b) => !b.isDemo)
      .map((b) => {
        const { plano, ate } = resumoAcesso(b);
        return { nome: b.name, slug: b.slug, plano, ate: emDia(ate) };
      });
  },
});

export const liberar = internalMutation({
  args: { negocio: v.string(), plano: planoValidator, dias: v.number(), nota: v.optional(v.string()), substituir: v.optional(v.boolean()) },
  handler: async (ctx, { negocio, plano, dias, nota, substituir = false }) => {
    conferirInteiro("dias", dias, substituir ? 0 : 1, MAX_DIAS);
    const id = ctx.db.normalizeId("businesses", negocio);
    const business = id
      ? await ctx.db.get(id)
      : await ctx.db
          .query("businesses")
          .withIndex("by_slug", (q) => q.eq("slug", negocio))
          .unique();
    if (!business || business.isDemo) throw new ConvexError("Negócio não encontrado.");
    const acesso = await conceder(ctx, business, { plano, dias, via: "manual", ...(nota ? { nota: corta(nota, 200) } : {}) }, substituir);
    return { nome: business.name, acesso: acesso.map((p) => ({ plano: p.plano, ate: emDia(p.ate) })) };
  },
});

/**
 * Antes de ligar a trava: quem já usa ganha um prazo de cortesia (uma vez por negócio; rodar de novo só alcança
 * quem entrou depois). Simulação por padrão: só grava com `aplicar: true`.
 */
export const cortesia = internalMutation({
  args: { dias: v.optional(v.number()), plano: v.optional(planoValidator), aplicar: v.optional(v.boolean()) },
  handler: async (ctx, { dias = 30, plano = "premium", aplicar = false }) => {
    conferirInteiro("dias", dias, 1, MAX_DIAS);
    const recebem: Array<{ nome: string; slug: string }> = [];
    let pulados = 0;
    for (const b of await ctx.db.query("businesses").collect()) {
      if (b.isDemo) continue;
      const grants = await ctx.db
        .query("accessGrants")
        .withIndex("by_business", (q) => q.eq("businessId", b._id))
        .collect();
      if (periodoAtual(b) || grants.some((g) => g.via === "cortesia")) {
        pulados++;
        continue;
      }
      recebem.push({ nome: b.name, slug: b.slug });
      if (aplicar) await conceder(ctx, b, { plano, dias, via: "cortesia" });
    }
    return { simulacao: !aplicar, plano, dias, total: recebem.length, pulados, recebem };
  },
});
