// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Equipe: papéis (RBAC), convites por e-mail, WhatsApp de cada membro.
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { can, normalizePhone, rolesWith } from "../convex/lib/permissions";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const base = {
      niche: "hamburgueria",
      city: "Curitiba, PR",
      neighborhood: "Centro",
      latitude: -25.4,
      longitude: -49.2,
      audience: "",
      tone: "",
      menuHighlights: [],
      ctas: {},
      goal: "",
    };
    const biz = await ctx.db.insert("businesses", { ...base, slug: "x", name: "Negócio X", isDemo: false });
    const owner = await ctx.db.insert("users", { email: "dono@x.com" });
    const reader = await ctx.db.insert("users", { email: "leitor@x.com" });
    const social = await ctx.db.insert("users", { email: "social@x.com" });
    await ctx.db.insert("memberships", { userId: owner, businessId: biz, role: "dono", createdAt: now });
    await ctx.db.insert("memberships", { userId: reader, businessId: biz, role: "leitura", createdAt: now });
    await ctx.db.insert("memberships", { userId: social, businessId: biz, role: "marketing", createdAt: now });
    return { biz, owner, reader, social };
  });
  const as = (userId: Id<"users">) => t.withIdentity({ subject: `${userId}|sessao-${userId}` });
  return { t, ids, as };
}

describe("contrato de permissões", () => {
  it("cada papel tem o que deve", () => {
    expect(can("leitura", "dados_ver")).toBe(true);
    expect(can("leitura", "conteudo_criar")).toBe(false);
    expect(can("marketing", "conteudo_publicar")).toBe(true);
    expect(can("marketing", "avaliacoes_responder")).toBe(false);
    expect(can("atendimento", "avaliacoes_responder")).toBe(true);
    expect(can("operacao", "diario_escrever")).toBe(true);
    expect(can("equipe", "integracoes_gerir")).toBe(false);
    expect(rolesWith("membros_gerir")).toEqual(["dono"]);
  });

  it("normaliza telefone brasileiro", () => {
    expect(normalizePhone("(41) 99999-0000")).toBe("5541999990000");
    expect(normalizePhone("+55 41 99999-0000")).toBe("5541999990000");
    expect(normalizePhone("123")).toBeNull();
  });
});

describe("papéis no backend", () => {
  it("só leitura vê, mas não escreve", async () => {
    const { ids, as } = await setup();
    const r = as(ids.reader);
    expect(await r.query(api.knowledge.list, { businessId: ids.biz })).toEqual([]);
    await expect(r.mutation(api.diary.add, { businessId: ids.biz, text: "acabou a batata", kind: "texto" })).rejects.toThrow(/Só leitura/);
    await expect(r.mutation(api.team.invite, { businessId: ids.biz, email: "a@b.com", role: "leitura" })).rejects.toThrow(/Só o dono/);
  });

  it("social media cria conteúdo mas não mexe na base de conhecimento", async () => {
    const { ids, as } = await setup();
    await expect(as(ids.social).mutation(api.knowledge.add, { businessId: ids.biz, kind: "fato", text: "x" })).rejects.toThrow(
      /Social media/,
    );
  });
});

describe("equipe", () => {
  it("dono convida por e-mail; no login a pessoa vira membro com papel e WhatsApp", async () => {
    const { t, ids, as } = await setup();
    const o = as(ids.owner);
    expect(await o.mutation(api.team.invite, { businessId: ids.biz, email: "Cozinha@X.com ", role: "operacao", phone: "(41) 98888-1111" })).toEqual({
      status: "convidado",
    });
    const before = await o.query(api.team.list, { businessId: ids.biz });
    expect(before.invites).toHaveLength(1);
    const newUser = await t.run((ctx) => ctx.db.insert("users", { email: "cozinha@x.com" }));
    expect(await t.mutation(internal.team.acceptInvites, { userId: newUser })).toBe(1);
    const mine = await as(newUser).query(api.tenancy.myBusinesses, {});
    expect(mine.map((m) => m.role)).toEqual(["operacao"]);
    const after = await o.query(api.team.list, { businessId: ids.biz });
    expect(after.invites).toHaveLength(0);
    expect(after.members.find((m) => m.role === "operacao")?.phone).toBe("5541988881111");
  });

  it("telefone não se repete entre pessoas; cada um edita o próprio; dono não é removido", async () => {
    const { ids, as } = await setup();
    const list = await as(ids.owner).query(api.team.list, { businessId: ids.biz });
    const readerM = list.members.find((m) => m.role === "leitura")!.membershipId;
    const socialM = list.members.find((m) => m.role === "marketing")!.membershipId;
    const ownerM = list.members.find((m) => m.role === "dono")!.membershipId;
    await as(ids.reader).mutation(api.team.setPhone, { businessId: ids.biz, membershipId: readerM, phone: "41 97777-2222" });
    await expect(
      as(ids.social).mutation(api.team.setPhone, { businessId: ids.biz, membershipId: socialM, phone: "41977772222" }),
    ).rejects.toThrow(/já está cadastrado/);
    await expect(
      as(ids.reader).mutation(api.team.setPhone, { businessId: ids.biz, membershipId: socialM, phone: "41966663333" }),
    ).rejects.toThrow(/Só o dono/);
    await expect(as(ids.owner).mutation(api.team.remove, { businessId: ids.biz, membershipId: ownerM })).rejects.toThrow(/dono/);
    // Quem não gerencia não vê o telefone dos outros.
    const seen = await as(ids.social).query(api.team.list, { businessId: ids.biz });
    expect(seen.members.find((m) => m.role === "leitura")?.phone).toBe("cadastrado");
  });
});
