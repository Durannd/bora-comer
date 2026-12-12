// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Ferramentas novas do copiloto: dia e horário, períodos, validade, permissão, confirmação e desfazer.
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { comparePeriods, findDates, helpFor, inventedNumbers, offerText, periodWindows, planHours, resolveDay } from "../convex/lib/copilotTools";
import { canAutoExecute } from "../convex/lib/autonomy";
import { toolsFor } from "../convex/lib/copilot";
import { openingHoursFromFacts, parseOpeningHours } from "../convex/lib/openingHours";
import { publicKnowledge } from "../convex/lib/publicPage";
import { stillValid } from "../convex/lib/validity";
import { resolvePendingAction } from "../convex/copilot";
import { membershipOf } from "../convex/lib/tenancy";

const at = (iso: string) => Date.parse(`${iso}:00-03:00`);
const SAT = at("2026-12-12T10:30"); // sábado

describe("dia falado", () => {
  it("resolve amanhã, dia da semana, data e recusa o que passou", () => {
    expect(resolveDay("amanhã", SAT)).toBe("2026-12-13");
    expect(resolveDay("hoje", at("2026-12-12T23:58"))).toBe("2026-12-12");
    expect(resolveDay("sexta", SAT)).toBe("2026-12-18");
    expect(resolveDay("24/12", SAT)).toBe("2026-12-24");
    expect(resolveDay("2026-12-11", SAT)).toBeNull();
    expect(resolveDay("2026-02-31", SAT)).toBeNull();
    expect(resolveDay("qualquer hora dessas", SAT)).toBeNull();
  });
});

describe("mudar horário", () => {
  const current = parseOpeningHours("terça a domingo, 18h às 23h");
  const change = (c: Partial<Parameters<typeof planHours>[0]>) => planHours({ quando: "amanhã", sempre: false, fechado: false, ...c }, current, SAT);

  it("um dia só vira horário especial, que não troca o da semana e vence sozinho", () => {
    const p = change({ fecha: "15h" });
    expect(p).toMatchObject({ fato: "Horário especial em 13/12/2026 (domingo): fecha às 15h", args: { quando: "2026-12-13", fecha: "15:00" } });
    const fato = (p as { fato: string }).fato;
    expect(openingHoursFromFacts([fato, "Horário de funcionamento: terça a domingo, 18h às 23h"])).toEqual(current);
    expect(stillValid(fato, at("2026-12-13T23:59"))).toBe(true);
    expect(stillValid(fato, at("2026-12-14T00:01"))).toBe(false);
  });

  it("de sempre mexe só nos dias citados", () => {
    const fecha = change({ quando: "domingo", sempre: true, fechado: true });
    expect(parseOpeningHours((fecha as { fato: string }).fato)).toEqual(parseOpeningHours("terça a sábado, 18h às 23h"));
    const cedo = change({ quando: "terça", sempre: true, fecha: "21:00" });
    const h = parseOpeningHours((cedo as { fato: string }).fato)!;
    expect(h[2]).toEqual([{ open: 1080, close: 1260 }]);
    expect(h[3]).toEqual([{ open: 1080, close: 1380 }]);
  });

  it("sem hora, sem dia legível ou sem horário salvo: pergunta em vez de inventar", () => {
    expect(change({})).toHaveProperty("erro");
    expect(change({ quando: "um dia", fecha: "15:00" })).toHaveProperty("erro");
    expect(change({ quando: "segunda", sempre: true, fecha: "15:00" })).toHaveProperty("erro");
    expect(planHours({ quando: "segunda", sempre: true, fechado: true }, null, SAT)).toHaveProperty("erro");
  });
});

describe("oferta, períodos, datas e ajuda", () => {
  it("validade entra no texto e a oferta vencida sai da página pública", () => {
    expect(offerText("Combo por R$ 39,90.", "domingo", SAT)).toEqual({ texto: "Combo por R$ 39,90 (válido até 13/12/2026)", validade: "2026-12-13" });
    expect(offerText("Combo por 39,90", "quando der", SAT)).toHaveProperty("erro");
    const rows = [{ kind: "oferta" as const, text: "Combo por R$ 30 (válido até 01/01/2020)" }, { kind: "oferta" as const, text: "Entrega grátis no Centro" }];
    expect(publicKnowledge(rows).offers).toEqual(["Entrega grátis no Centro"]);
  });

  it("preço que o dono não disse é barrado; por extenso fica para o cartão", () => {
    expect(inventedNumbers("combo por 29,90", "faz promo do combo")).toEqual(["29.9"]);
    expect(inventedNumbers("combo por R$ 39,90", "combo a 39.90")).toEqual([]);
    expect(inventedNumbers("combo por 40", "combo por quarenta reais")).toEqual([]);
  });

  it("este mês compara com os mesmos dias do anterior, sem somar concorrente", () => {
    const w = periodWindows("mes", SAT);
    expect(w.atual.from).toBe(at("2026-12-01T00:00"));
    expect(w.anterior.from).toBe(at("2026-11-01T00:00"));
    expect(w.anterior.to - w.anterior.from).toBe(w.atual.to - w.atual.from);
    // 31 de março contra fevereiro: a janela não invade março.
    const march = periodWindows("mes", at("2027-03-31T12:00"));
    expect(march.anterior.to).toBe(march.atual.from);
    const r = comparePeriods(
      "mes",
      {
        posts: [{ status: "publicado", publishedAt: at("2026-12-05T10:00"), metrics: { source: "simulado", reach: 200, likes: 10, comments: 0 } }],
        signals: [{ date: at("2026-12-05T10:00"), rating: 5 }, { date: at("2026-11-05T10:00"), rating: 4 }, { date: at("2026-12-05T10:00"), rating: 1, competitorId: "x" }],
        clicks: [at("2026-12-02T10:00"), at("2026-11-02T10:00"), at("2026-11-20T10:00")],
      },
      SAT,
    );
    expect(r.linhas.find((l) => l.nome === "nota média")).toMatchObject({ atual: 5, anterior: 4, variacao: "↑ 25%" });
    expect(r.linhas.find((l) => l.nome.startsWith("cliques"))).toMatchObject({ atual: 1, anterior: 1 });
    expect(r.aviso).toMatch(/SIMULADO/);
  });

  it("acha o Dia das Mães e avisa quando a data não existe", () => {
    expect(findDates("hamburgueria", "o que eu posto no dia das mães", SAT).datas[0]).toMatchObject({ data: "09/05/2027 (domingo)" });
    expect(findDates("hamburgueria", "dia do astronauta", SAT).aviso).toBeTruthy();
  });

  it("ajuda e ferramentas seguem o papel; nada novo roda sem confirmar", () => {
    const names = (r: Parameters<typeof toolsFor>[0]) => toolsFor(r).map((t) => t.name);
    for (const t of ["mudar_horario", "criar_oferta", "tirar_da_base"]) {
      expect(names("dono")).toContain(t);
      expect(names("marketing")).not.toContain(t);
      expect(names("atendimento")).not.toContain(t);
    }
    expect(names("leitura")).not.toContain("desfazer");
    expect(helpFor("leitura").map((h) => h.assunto)).toEqual(["Números e ideias"]);
    expect(helpFor("atendimento").some((h) => /Aprovar|Oferta|Equipe/.test(h.assunto))).toBe(false);
    for (const t of ["mudar_horario", "criar_oferta", "tirar_da_base", "desfazer", "rejeitar_post"]) expect(canAutoExecute(t, null, () => "automatico")).toBe(false);
  });
});

// ---------- No banco: proposta, confirmação e desfazer ----------

const modules = import.meta.glob("../convex/**/*.ts");

async function setup(role: "dono" | "marketing" = "dono") {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const userId = await ctx.db.insert("users", { email: "a@exemplo.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: "real", name: "Burger Real", niche: "hamburgueria", city: "Curitiba, PR", neighborhood: "Centro", latitude: 0, longitude: 0,
      audience: "", tone: "", menuHighlights: [], ctas: { whatsapp: "+55 41 98765-4321" }, goal: "", isDemo: false,
    });
    await ctx.db.insert("memberships", { userId, businessId, role, createdAt: now });
    const threadId = await ctx.db.insert("chatThreads", { businessId, userId, title: "t", createdAt: now, updatedAt: now });
    await ctx.db.insert("media", { businessId, filename: "fachada.jpg", contentType: "image/jpeg", kind: "image", status: "pronto", createdAt: now });
    const postId = await ctx.db.insert("posts", {
      businessId, origin: "manual", title: "Smash de sexta", format: "foto", hook: "", takes: [], caption: "Vem de smash", hashtags: [],
      cta: { channel: "whatsapp", text: "" }, audio: { kind: "original", name: "" }, scheduledFor: now + 2 * 86400000, rationale: "", status: "agendado",
      render: { status: "preview" }, createdAt: now,
    });
    const offerId = await ctx.db.insert("knowledge", { businessId, kind: "oferta", text: "Combo por R$ 39,90", createdAt: now });
    await ctx.db.insert("knowledge", { businessId, kind: "fato", text: "Horário de funcionamento: todos os dias, 18h às 23h", createdAt: now });
    return { userId, businessId, threadId, postId, offerId };
  });
  const propose = (tool: string, args: Record<string, unknown> = {}) =>
    t.query(internal.copilot.proposeWrite, { threadId: ids.threadId, tool, args: JSON.stringify(args) });
  /** Cartão na conversa + toque em Confirmar (o mesmo resolvePendingAction do site e dos canais). */
  const card = async (tool: string, args: Record<string, unknown> = {}) => {
    const p = await propose(tool, args);
    if (!("label" in p)) throw new Error(JSON.stringify(p));
    const a = JSON.stringify(p.args);
    return t.run((ctx) =>
      ctx.db.insert("chatMessages", {
        threadId: ids.threadId, role: "assistant", content: "Posso?", status: "ok", createdAt: Date.now(),
        pendingAction: { tool, args: a, label: p.label }, pendingActions: [{ tool, args: a, label: p.label }],
        toolCalls: [{ name: tool, args: a, status: "aguardando_confirmacao" }],
      }),
    );
  };
  const confirm = (messageId: Id<"chatMessages">) =>
    t.run(async (ctx) => {
      const msg = (await ctx.db.get(messageId))!;
      const thread = (await ctx.db.get(ids.threadId))!;
      const tenant = (await membershipOf(ctx, ids.userId, ids.businessId))!;
      return resolvePendingAction(ctx as never, { msg, thread, tenant, accept: true, channel: "web" });
    });
  const post = () => t.run((ctx) => ctx.db.get(ids.postId));
  const facts = () => t.run(async (ctx) => (await ctx.db.query("knowledge").collect()).map((k) => k.text));
  return { t, ids, propose, card, confirm, post, facts };
}

describe("confirmação e desfazer no banco", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] }); // os jobs agendados não rodam aqui
  });

  it("cancelar post agendado cancela de verdade; desfaz traz de volta uma vez só", async () => {
    const w = await setup();
    const id = await w.card("rejeitar_post", { post_id: w.ids.postId });
    expect((await w.post())!.status).toBe("agendado"); // só o cartão não muda nada
    expect((await w.confirm(id)).ok).toBe(true);
    expect((await w.post())!.status).toBe("rejeitado");
    const undo = await w.card("desfazer");
    expect((await w.confirm(undo)).ok).toBe(true);
    expect((await w.post())!.status).toBe("aprovacao");
    // 2º toque não repete e não há mais o que desfazer.
    expect((await w.confirm(undo)).already).toBe(true);
    expect(await w.propose("desfazer")).toHaveProperty("erro");
  });

  it("tirar da agenda mantém o post na fila", async () => {
    const w = await setup();
    await w.confirm(await w.card("rejeitar_post", { post_id: w.ids.postId, voltar_para_fila: true }));
    expect((await w.post())!.status).toBe("aprovacao");
  });

  it("remarcar e desfazer volta ao horário de antes; mudou no meio, recusa", async () => {
    const w = await setup();
    const before = (await w.post())!.scheduledFor;
    await w.confirm(await w.card("reagendar_post", { post_id: w.ids.postId, quando: new Date(Date.now() + 5 * 86400000 - 3 * 3600000).toISOString().slice(0, 16) }));
    expect((await w.post())!.scheduledFor).not.toBe(before);
    const undo = await w.card("desfazer");
    await w.t.run((ctx) => ctx.db.patch(w.ids.postId, { scheduledFor: Date.now() + 9 * 86400000 }));
    expect((await w.confirm(undo)).ok).toBe(false);
    expect((await w.post())!.scheduledFor).not.toBe(before);
  });

  it("horário de sempre substitui o antigo e o desfaz restaura", async () => {
    const w = await setup();
    await w.confirm(await w.card("mudar_horario", { quando: "segunda", sempre: true, fechado: true }));
    expect((await w.facts()).filter((f) => f.startsWith("Horário"))).toEqual(["Horário de funcionamento: terça a domingo, 18h às 23h; fechado segunda"]);
    await w.confirm(await w.card("desfazer"));
    expect((await w.facts()).filter((f) => f.startsWith("Horário"))).toEqual(["Horário de funcionamento: todos os dias, 18h às 23h"]);
  });

  it("fechar mais cedo com aviso salva o horário e pede UM post", async () => {
    const w = await setup();
    const id = await w.card("mudar_horario", { quando: "amanhã", sempre: false, fecha: "15:00", avisar: true });
    await w.confirm(id);
    await w.confirm(id);
    expect((await w.facts()).filter((f) => f.startsWith("Horário"))).toHaveLength(2);
    const jobs = await w.t.run((ctx) => ctx.db.query("copilotJobs").collect());
    expect(jobs.map((j) => j.tool)).toEqual(["criar_rascunho_post"]);
  });

  it("oferta: cadastro único, post pronto ganha o link e repetir não duplica", async () => {
    const w = await setup();
    await w.confirm(await w.card("criar_oferta", { oferta: "Smash em dobro por R$ 30" }));
    await w.confirm(await w.card("criar_oferta", { oferta: "Smash em dobro por R$ 30" }));
    expect((await w.facts()).filter((f) => f.startsWith("Smash"))).toHaveLength(1);
    vi.stubEnv("APP_URL", "https://ravi.exemplo");
    const job = await w.t.run((ctx) => ctx.db.query("copilotJobs").first());
    await w.t.mutation(internal.copilot.finishJob, { jobId: job!._id, ok: true, postId: w.ids.postId });
    const links = await w.t.run((ctx) => ctx.db.query("trackedLinks").collect());
    expect(links).toHaveLength(1);
    const texts = await w.t.run(async (ctx) => (await ctx.db.query("chatMessages").collect()).map((m) => m.content));
    expect(texts.some((c) => c.includes(`https://ravi.exemplo/r/${links[0].code}`))).toBe(true);
    vi.unstubAllEnvs();
  });

  it("preço inventado pelo modelo não vira cartão", async () => {
    const w = await setup();
    await w.t.run((ctx) => ctx.db.insert("chatMessages", { threadId: w.ids.threadId, role: "user", content: "faz uma promo do smash", status: "ok", createdAt: Date.now() }));
    expect(await w.propose("criar_oferta", { oferta: "Smash por R$ 19,90" })).toHaveProperty("erro");
  });

  it("social media não muda horário nem desfaz o que não pode fazer; item de outro negócio não existe", async () => {
    const w = await setup("marketing");
    expect(await w.propose("mudar_horario", { quando: "amanhã", sempre: false, fechado: true })).toHaveProperty("erro");
    await w.t.run((ctx) =>
      ctx.db.insert("chatMessages", {
        threadId: w.ids.threadId, role: "assistant", content: "Feito", status: "ok", createdAt: Date.now(),
        toolCalls: [{ name: "adicionar_conhecimento", args: JSON.stringify({ tipo: "oferta", texto: "Combo por R$ 39,90" }), status: "confirmada" }],
      }),
    );
    expect((await w.propose("desfazer")) as { erro: string }).toMatchObject({ erro: expect.stringMatching(/não permite/) });
    const d = await setup();
    const other = await d.t.run(async (ctx) => {
      const b = (await ctx.db.get(d.ids.businessId))!;
      const { _id, _creationTime, ...rest } = b;
      void _id;
      void _creationTime;
      const b2 = await ctx.db.insert("businesses", { ...rest, slug: "outro" });
      return ctx.db.insert("knowledge", { businessId: b2, kind: "oferta", text: "x", createdAt: 1 });
    });
    expect(await d.propose("tirar_da_base", { item_id: other })).toHaveProperty("erro");
  });
});
