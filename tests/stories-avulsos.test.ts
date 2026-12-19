// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Story avulso: do pedido ao Instagram. Nada sai sem o OK na prévia certa, uma vez só, dentro do plano.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";
import { cipherContext } from "../convex/integrations";
import { encryptSecret } from "../convex/lib/crypto";
import { grupoDe } from "../convex/lib/ferramentasSobDemanda";
import { recursoDoPlano } from "../convex/lib/planos";
import { soRepete, devolveAcentos, faltaDizerPromocao, limparTexto, okDoStory, quandoDaPrevia, STORIES_POR_DIA_DEMO, STORY_PALAVRA } from "../convex/lib/storyPedido";
import { parseReplyId } from "../convex/lib/whatsapp";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const DONA = "910001";
const NOW = Date.parse("2026-12-16T18:30:00-03:00"); // quarta
const ENV = { ...process.env };
const KEY = btoa("k".repeat(32));

type Call = { path: string; body: Record<string, unknown> };
let graph: Call[] = [];
let sent: Array<{ text: string; photo?: string; buttons: Array<{ id: string; title: string }> }> = [];
let falha: (call: Call) => Response | null = () => null;
let ia: Record<string, unknown> | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  graph = [];
  sent = [];
  falha = () => null;
  ia = null;
  Object.assign(process.env, {
    INTEGRATIONS_KEY: KEY, TELEGRAM_BOT_TOKEN: "123456:token-de-teste_TG", TELEGRAM_WEBHOOK_SECRET: "segredo_de-teste-42", TELEGRAM_BOT_USERNAME: "@BocaTesteBot",
    SITE_URL: "https://ravi.teste", APP_URL: "https://ravi.teste", RENDER_SECRET: "segredo-de-teste",
  });
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_VERTEX_KEY;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
      if (url.startsWith("https://api.telegram.org/")) {
        const rows = (body.reply_markup?.inline_keyboard ?? []) as Array<Array<{ callback_data?: string; text: string }>>;
        if (/send(Message|Photo|Video)/.test(url))
          sent.push({ text: String(body.text ?? body.caption ?? ""), photo: body.photo ?? body.video, buttons: rows.flat().map((b) => ({ id: b.callback_data ?? "", title: b.text })) });
        return Response.json({ ok: true, result: { message_id: sent.length } });
      }
      if (url.includes("googleapis.com")) {
        if (!ia) return new Response("{}", { status: 500 });
        return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(ia) }] }, finishReason: "STOP" }] });
      }
      if (url.includes("ravi.teste/api/render")) {
        graph.push({ path: "render", body });
        return Response.json({ urls: ["https://blob.teste/arte.jpg"] });
      }
      if (url.startsWith("https://blob.teste/")) return new Response("jpg", { headers: { "content-type": "image/jpeg" } });
      if (url.includes("content_publishing_limit")) return Response.json({ data: [{ quota_usage: 1, config: { quota_total: 50 } }] });
      if (url.includes("graph.instagram.com") && init?.method === "POST") {
        const call = { path: url.split("/").pop()!, body };
        graph.push(call);
        return falha(call) ?? Response.json({ id: call.path === "media_publish" ? `pub-${body.creation_id}` : `st${graph.length}` });
      }
      if (url.includes("status_code")) return Response.json({ status_code: "FINISHED" });
      return Response.json({});
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

async function setup(o: { business?: Partial<Doc<"businesses">>; foto?: boolean; instagram?: boolean; role?: "dono" | "marketing" } = {}) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const user = await ctx.db.insert("users", { email: "dona@loja.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: "loja", name: "Loja", niche: "restaurante", city: "Curitiba, PR", neighborhood: "Centro", latitude: 0, longitude: 0,
      audience: "", tone: "", menuHighlights: [], ctas: {}, goal: "", isDemo: false, ...o.business,
    });
    await ctx.db.insert("memberships", { userId: user, businessId, role: o.role ?? "dono", createdAt: NOW, telegramUserId: DONA });
    if (o.instagram !== false) {
      const secret = await encryptSecret("IGtoken", KEY, cipherContext(businessId, "instagram"));
      await ctx.db.insert("integrations", { businessId, provider: "instagram", ...secret, config: { igUserId: "77" }, status: "ok", updatedAt: NOW });
    }
    const foto = (nome: string, extra: Partial<Doc<"media">> = {}) =>
      ctx.db.insert("media", { businessId, filename: `${nome}.jpg`, contentType: "image/jpeg", kind: "image", status: "pronto", publicPath: `/demo-media/${nome.toLowerCase()}.jpg`, description: nome, dishes: [nome], createdAt: NOW - 86400000, ...extra });
    const lasanha = o.foto === false ? undefined : await foto("Lasanha");
    const nhoque = o.foto === false ? undefined : await foto("Nhoque");
    const threadId = await ctx.db.insert("chatThreads", { businessId, userId: user, title: "c", createdAt: NOW, updatedAt: NOW });
    return { user, business: businessId, lasanha, nhoque, threadId };
  });
  const drain = async (min = 10) => {
    for (let i = 0; i < min; i++) {
      vi.advanceTimersByTime(60000);
      await t.finishInProgressScheduledFunctions();
    }
  };
  const as = t.withIdentity({ subject: `${ids.user}|s` });
  const get = async (id: Id<"stories">) => (await t.run((ctx) => ctx.db.get(id)))!;
  const pede = async (args: { pedido: string; mediaId?: Id<"media">; postId?: Id<"posts"> }) => {
    const id = await as.mutation(api.storiesAvulsos.ask, { businessId: ids.business, ...args });
    await drain(1);
    return id;
  };
  /** Como na conversa: mensagem do dono + ferramenta. */
  const fala = async (texto: string, tool: string, args: Record<string, unknown> = {}, channel: "web" | "telegram" = "telegram") => {
    const messageId = await t.run(async (ctx) => {
      await ctx.db.insert("chatMessages", { threadId: ids.threadId, role: "user", content: texto, status: "ok", createdAt: Date.now(), channel });
      return ctx.db.insert("chatMessages", { threadId: ids.threadId, role: "assistant", content: "", status: "gerando", createdAt: Date.now(), channel, origin: { userId: ids.user, telegramUserId: DONA } });
    });
    const p = await t.query(internal.copilot.proposeWrite, { threadId: ids.threadId, tool, args: JSON.stringify(args) });
    if ("erro" in p) return { messageId, erro: p.erro };
    if ("sugestao" in p) throw new Error("sugestão");
    if (!p.auto) return { messageId, cartao: p };
    const out = await t.mutation(internal.copilot.executeAuto, { messageId, tool, args: JSON.stringify(p.args) });
    await t.mutation(internal.copilot.patchMessage, { messageId, status: "ok", content: out.message });
    return { messageId, out };
  };
  const ultimo = () => t.run(async (ctx) => (await ctx.db.query("stories").order("desc").first())!);
  const botao = (data: string) => t.mutation(internal.messaging.storyDecision, { provider: "telegram", address: DONA, ...(() => {
    const a = parseReplyId(data) as { kind: "aprovar_story"; storyId: string; seen: string };
    return { storyId: a.storyId, decision: a.kind, versao: Number(a.seen) };
  })() });
  return { t, ids, as, get, drain, pede, fala, ultimo, botao };
}
const noAr = () => graph.filter((c) => c.path === "media_publish");
const previa = () => sent.filter((m) => m.buttons.some((b) => b.title === "Pode")).at(-1)!;

describe("o que a pessoa escreve", () => {
  it("reconhece story escrito de qualquer jeito", () => {
    for (const p of ["posta um storie", "põe no story", "faz uns storys", "bota nos stories", "stori de hoje", "um istorie"]) {
      expect(STORY_PALAVRA.test(p), p).toBe(true);
    }
    for (const p of ["posta um storie", "faz um istorie agora"]) expect(["posts", "completo"], p).toContain(grupoDe(p));
    expect(STORY_PALAVRA.test("a história da loja")).toBe(false);
  });
  it("só é OK o que é OK", () => {
    expect(okDoStory("pode")).toEqual({});
    expect(okDoStory("Pode postar!")).toEqual({});
    expect(okDoStory("sim, pode")).toEqual({});
    expect(okDoStory("ficou ótimo, pode postar agora")).toEqual({ quando: "agora" });
    expect(okDoStory("pode às 18h")).toEqual({ quando: "as 18h" });
    expect(okDoStory("às 18h")).toEqual({ quando: "as 18h", soHora: true });
    for (const t of ["pode mudar o texto", "não", "pode trocar a foto?", "gostei mas tira o preço", "quanto vendi hoje", "oi"]) expect(okDoStory(t), t).toBeNull();
  });
  it("promoção sem dizer qual: pergunta; já dita ou cadastrada: segue", () => {
    expect(faltaDizerPromocao("faz um story da promoção de hoje", [])).toBe(true);
    expect(faltaDizerPromocao("faz um story da promoção de hoje", ["Combo a R$ 30"])).toBe(false);
    expect(faltaDizerPromocao("story da promoção: pizza em dobro", [])).toBe(false);
    expect(faltaDizerPromocao("story do smash", [])).toBe(false);
  });
  it("texto da arte: sem emoji, nunca cortado no meio", () => {
    expect(limparTexto("“Hoje tem lasanha 🍝.”", 60)).toBe("Hoje tem lasanha");
    expect(limparTexto("Hoje tem lasanha. E amanhã tem nhoque com molho da casa", 30)).toBe("Hoje tem lasanha");
    expect(limparTexto("palavra ".repeat(20), 30)).toBe("");
  });
  it("acento que a IA perdeu volta, sem mexer em palavra que existe dos dois jeitos", () => {
    expect(devolveAcentos("So hoje, pia: pede ate as 15h", "só hoje. Tom de piá. Aberto até 15h")).toBe("Só hoje, piá: pede até as 15h");
    expect(devolveAcentos("O pao esta pronto", "esta semana está valendo")).toBe("O pao esta pronto");
  });
  it("frase que só repete o dono não vai para conferência; número ou palavra a mais vai", () => {
    expect(soRepete("Smash duplo por R$ 29,90, só hoje", "smash duplo por 29,90 so hoje")).toBe(true);
    expect(soRepete("Smash duplo por 19,90", "smash duplo por 29,90 so hoje")).toBe(false);
    expect(soRepete("Smash duplo grátis", "smash duplo por 29,90")).toBe(false);
    expect(soRepete("", "smash")).toBe(false);
  });
  it("sem Instagram, a prévia não promete hora", () => {
    expect(quandoDaPrevia({ quando: 0 }, NOW, true)).toMatch(/guardar e postar/);
  });
});

describe("do pedido ao Instagram", () => {
  it("pelo Telegram: prévia com a arte e os botões, Pode, e sai uma vez só", async () => {
    const s = await setup();
    const r = await s.fala("posta um storie", "criar_story", { pedido: "posta um storie" });
    expect(r.out).toMatchObject({ ok: true, message: expect.stringContaining("Estou montando o story") });
    await s.drain(4);
    expect(previa()).toMatchObject({ photo: expect.any(String), buttons: [{ title: "Pode" }, { title: "Quero mudar" }, { title: "Cancelar" }] });
    expect(await s.ultimo()).toMatchObject({ etapa: "aprovacao", versao: 1 });
    expect(noAr()).toHaveLength(0);
    const pode = previa().buttons[0].id;
    expect(await s.botao(pode)).toMatch(/vai sair|saindo agora/);
    expect(await s.botao(pode)).toMatch(/já está/);
    await s.drain(300);
    expect(noAr()).toHaveLength(1);
    const st = await s.ultimo();
    expect(st).toMatchObject({ etapa: "aprovado", story: { status: "publicado" } });
    expect(graph.find((c) => c.body.media_type === "STORIES")!.body).not.toHaveProperty("caption");
    expect(sent.at(-1)!.text).toMatch(/saiu no Instagram/);
    expect(st.image).toBeDefined();
  });

  it("“pode agora” escrito logo depois da prévia aprova sem passar pela IA", async () => {
    const s = await setup();
    await s.fala("faz um story da lasanha", "criar_story", { pedido: "lasanha" });
    await s.drain(4);
    const msg = await s.t.run(async (ctx) => {
      await ctx.db.insert("chatMessages", { threadId: s.ids.threadId, role: "user", content: "pode agora", status: "ok", createdAt: Date.now(), channel: "telegram" });
      return ctx.db.insert("chatMessages", { threadId: s.ids.threadId, role: "assistant", content: "", status: "gerando", createdAt: Date.now(), channel: "telegram" });
    });
    await s.t.action(internal.copilot.respond, { messageId: msg });
    expect((await s.t.run((ctx) => ctx.db.get(msg)))!.content).toMatch(/saindo agora/);
    await s.drain(5);
    expect(noAr()).toHaveLength(1);
  });

  it("modelo que chama a ferramenta de post para um story é mandado para a certa", async () => {
    const s = await setup();
    expect(await s.fala("posta um storie", "criar_rascunho_post", {})).toMatchObject({ erro: expect.stringContaining("criar_story") });
  });

  it("escolhe a foto do assunto, e sem foto que sirva pede uma", async () => {
    const s = await setup();
    expect(await s.get(await s.pede({ pedido: "story do nhoque" }))).toMatchObject({ etapa: "aprovacao", mediaId: s.ids.nhoque });
    const semFoto = await s.get(await s.pede({ pedido: "story da feijoada" }));
    expect(semFoto).toMatchObject({ etapa: "falhou", erro: expect.stringMatching(/Me mande uma foto/) });
    const vazio = await setup({ foto: false });
    expect(await vazio.get(await vazio.pede({ pedido: "posta um story" }))).toMatchObject({ etapa: "falhou", erro: expect.stringMatching(/Me mande uma foto/) });
  });

  it("varia a foto de um pedido para o outro", async () => {
    const s = await setup();
    const a = await s.get(await s.pede({ pedido: "posta um story" }));
    const b = await s.get(await s.pede({ pedido: "posta um story" }));
    expect(a.mediaId).not.toBe(b.mediaId);
    expect(a.arte!.composicao).not.toBe(b.arte!.composicao);
  });

  it("texto da IA passa pela trava de promessa; o que o dono escreveu vale", async () => {
    process.env.GEMINI_API_KEY = "teste";
    const s = await setup();
    ia = { foto: 0, frase: "Lasanha com 50% de desconto", apoio: "Clique no link", titulo: "Lasanha" };
    const inventado = await s.get(await s.pede({ pedido: "story da lasanha" }));
    expect(`${inventado.frase} ${inventado.apoio ?? ""}`).not.toMatch(/50%|link/);
    // Tirou a frase: diz o que tirou, nunca some calado.
    expect(inventado.nota).toMatch(/Tirei “Lasanha com 50% de desconto”/);
    const dito = await s.get(await s.pede({ pedido: "story da lasanha com 50% de desconto" }));
    expect(dito.frase).toBe("Lasanha com 50% de desconto");
  });

  it("“essa no story” acha a foto que esta pessoa mandou, mesmo depois da análise, e nunca a de outra", async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      await ctx.db.patch(s.ids.threadId, { tgUserId: DONA });
      await ctx.db.patch(s.ids.lasanha!, { enviada: { to: DONA, at: NOW - 60000 } });
      await ctx.db.patch(s.ids.nhoque!, { enviada: { to: "999", at: NOW } });
    });
    await s.fala("coloca essa no story", "criar_story", { foto: "mandada" });
    expect((await s.ultimo()).mediaId).toBe(s.ids.lasanha);
    // Quem mandou não vai para a tela (a conta da demo é de muita gente).
    expect(JSON.stringify(await s.as.query(api.media.list, { businessId: s.ids.business }))).not.toContain("enviada");
  });

  it("vídeo curto vai inteiro; longo é recusado com alternativa", async () => {
    const s = await setup();
    const [curto, longo] = await s.t.run((ctx) =>
      Promise.all([20, 95].map((durationSec) => ctx.db.insert("media", { businessId: s.ids.business, filename: "v.mp4", contentType: "video/mp4", kind: "video", status: "pronto", publicPath: `/demo-media/v${durationSec}.mp4`, durationSec, createdAt: NOW }))),
    );
    const id = await s.pede({ pedido: "põe no story", mediaId: curto });
    expect(await s.get(id)).toMatchObject({ etapa: "aprovacao", video: { segundos: 20 } });
    await s.as.mutation(api.storiesAvulsos.approve, { storyId: id, versao: 1, quando: 0 });
    await s.drain(5);
    expect(graph.find((c) => c.body.media_type === "STORIES")!.body.video_url).toMatch(/v20\.mp4/);
    await expect(s.pede({ pedido: "põe no story", mediaId: longo })).rejects.toThrow(/Eu não corto vídeo/);
  });

  it("post já publicado vira story; post que não saiu explica", async () => {
    const s = await setup();
    const novo = (status: "publicado" | "aprovacao") =>
      s.t.run(async (ctx) =>
        ctx.db.insert("posts", {
          businessId: s.ids.business, origin: "manual", title: "Prato novo", format: "foto", hook: "", takes: [], caption: "Massa feita em casa.", hashtags: [], cta: { channel: "whatsapp", text: "" },
          audio: { kind: "original", name: "" }, scheduledFor: NOW, rationale: "", status, publishedAt: NOW, publishMode: "instagram", render: { status: "preview" }, createdAt: NOW,
          slides: [{ mediaId: s.ids.lasanha, layers: [] }], aspect: "4:5", slideImages: [await ctx.storage.store(new Blob(["jpg"], { type: "image/jpeg" }))],
        }),
      );
    const post = await novo("publicado");
    const id = await s.pede({ pedido: "põe esse post no story", postId: post });
    expect(await s.get(id)).toMatchObject({ etapa: "aprovacao", titulo: "Prato novo" });
    await s.as.mutation(api.storiesAvulsos.approve, { storyId: id, versao: 1, quando: 0 });
    await s.drain(5);
    expect(noAr()).toHaveLength(1);
    expect((await s.t.run((ctx) => ctx.db.get(post)))!.story).toBeUndefined();
    await expect(s.pede({ pedido: "x", postId: await novo("aprovacao") })).rejects.toThrow(/ainda não saiu/);
  });
});

describe("mudar, cancelar e falhar", () => {
  it("mudança invalida o botão velho; a prévia nova vale", async () => {
    const s = await setup();
    await s.fala("story da lasanha", "criar_story", { pedido: "lasanha" });
    await s.drain(4);
    const velho = previa().buttons[0].id;
    expect(await s.botao(previa().buttons[1].id)).toMatch(/O que você quer mudar/);
    await s.fala("escreve Hoje tem lasanha", "mudar_story", { texto: "Hoje tem lasanha" });
    await s.drain(4);
    expect(await s.ultimo()).toMatchObject({ etapa: "aprovacao", versao: 2, frase: "Hoje tem lasanha" });
    await expect(s.botao(velho)).rejects.toThrow(/mudou depois da prévia/);
    expect(await s.botao(previa().buttons[0].id)).toMatch(/vai sair|saindo/);
  });

  it("mudar o conteúdo de um já marcado tira da fila e pede OK de novo; só a hora, remarca", async () => {
    const s = await setup();
    const id = await s.pede({ pedido: "posta um story" });
    await s.as.mutation(api.storiesAvulsos.approve, { storyId: id, versao: 1, quando: NOW + 3 * 3600000 });
    await s.as.mutation(api.storiesAvulsos.change, { storyId: id, versao: 1, quando: NOW + 5 * 3600000 });
    expect(await s.get(id)).toMatchObject({ etapa: "aprovado", story: { at: NOW + 5 * 3600000 } });
    const antes = (await s.get(id)).mediaId;
    await s.as.mutation(api.storiesAvulsos.change, { storyId: id, versao: 1, outraFoto: true });
    await s.drain(400);
    expect(noAr()).toHaveLength(0);
    const depois = await s.get(id);
    expect(depois).toMatchObject({ etapa: "aprovacao", versao: 2 });
    expect(depois.mediaId).not.toBe(antes);
    expect(depois.approvedAt).toBeUndefined();
  });

  it("outra foto do mesmo assunto que não existe: avisa, e a arte de antes continua valendo", async () => {
    const s = await setup();
    const id = await s.pede({ pedido: "story da lasanha" });
    const { image } = await s.get(id);
    await s.as.mutation(api.storiesAvulsos.change, { storyId: id, versao: 1, outraFoto: true });
    await s.drain(1);
    expect(await s.get(id)).toMatchObject({ etapa: "aprovacao", versao: 3, image, mediaId: s.ids.lasanha, nota: expect.stringContaining("Não tenho outra foto") });
  });

  it("cancelado não sai", async () => {
    const s = await setup();
    const id = await s.pede({ pedido: "story da lasanha" });
    await s.as.mutation(api.storiesAvulsos.approve, { storyId: id, versao: 1, quando: NOW + 3600000 });
    expect(await s.as.mutation(api.storiesAvulsos.cancel, { storyId: id })).toMatch(/Cancelei/);
    await s.drain(120);
    expect(noAr()).toHaveLength(0);
    expect(await s.as.query(api.storiesAvulsos.list, { businessId: s.ids.business })).toEqual([]);
  });

  it("texto que fala de hoje não pode ficar para amanhã", async () => {
    const s = await setup();
    const id = await s.pede({ pedido: "story da lasanha" });
    await s.as.mutation(api.storiesAvulsos.change, { storyId: id, versao: 1, frase: "Hoje tem lasanha" });
    await s.drain(1);
    await expect(s.as.mutation(api.storiesAvulsos.approve, { storyId: id, versao: 2, quando: NOW + 24 * 3600000 })).rejects.toThrow(/fala de hoje/);
  });

  it("recusa do Instagram: não repete, avisa e deixa de contar", async () => {
    const s = await setup();
    falha = () => Response.json({ error: { message: "The image size is too large", code: 36000 } }, { status: 400 });
    await s.fala("story da lasanha", "criar_story", { pedido: "lasanha" });
    await s.drain(4);
    await s.botao(previa().buttons[0].id);
    await s.drain(400);
    const st = await s.ultimo();
    expect(st).toMatchObject({ etapa: "falhou", story: { status: "erro" } });
    expect(st.approvedAt).toBeUndefined();
    expect(noAr()).toHaveLength(0);
    expect(sent.at(-1)!.text).toMatch(/não saiu/);
    falha = () => null;
    await s.as.mutation(api.storiesAvulsos.change, { storyId: st._id, versao: st.versao });
    await s.as.mutation(api.storiesAvulsos.approve, { storyId: st._id, versao: st.versao + 1, quando: 0 });
    await s.drain(5);
    expect(noAr()).toHaveLength(1);
  });

  it("Instagram desligado ou plano vencido antes da hora: não sai e avisa o motivo", async () => {
    const s = await setup();
    const id = await s.pede({ pedido: "story da lasanha" });
    await s.as.mutation(api.storiesAvulsos.approve, { storyId: id, versao: 1, quando: NOW + 3600000 });
    await s.t.run(async (ctx) => {
      for (const i of await ctx.db.query("integrations").collect()) await ctx.db.delete(i._id);
    });
    await s.drain(120);
    expect(await s.get(id)).toMatchObject({ etapa: "falhou", erro: expect.stringMatching(/Instagram não está mais conectado/) });
  });

  it("sem Instagram: o OK entrega a arte e nada é publicado", async () => {
    const s = await setup({ instagram: false });
    const id = await s.pede({ pedido: "story da lasanha" });
    expect(await s.as.mutation(api.storiesAvulsos.approve, { storyId: id, versao: 1 })).toMatch(/guarde a imagem/);
    await s.drain(60);
    expect(await s.get(id)).toMatchObject({ etapa: "entregue" });
    expect(graph.filter((c) => c.path !== "render")).toHaveLength(0);
    expect((await s.as.query(api.storiesAvulsos.list, { businessId: s.ids.business }))[0]).toMatchObject({ situacao: "entregue", imageUrl: expect.any(String) });
  });
});

describe("limites", () => {
  const cheio = (s: Awaited<ReturnType<typeof setup>>, n: number, etapa: "aprovado" | "cancelado" = "aprovado") =>
    s.t.run(async (ctx) => {
      for (let i = 0; i < n; i++)
        await ctx.db.insert("stories", { businessId: s.ids.business, askedBy: s.ids.user, etapa, pedido: "x", titulo: "x", versao: 1, createdAt: NOW - 3600000, updatedAt: NOW, ...(etapa === "aprovado" ? { approvedAt: NOW - 3600000 } : {}) });
    });
  it.each(["basico", "premium"] as const)("%s: o teto vale na aprovação, e o story do post não conta", async (plano) => {
    const teto = recursoDoPlano(plano, "stories").limite!;
    process.env.ACESSO_EXIGE_PLANO = "1";
    const s = await setup({ business: { acesso: [{ plano, ate: NOW + 20 * 86400000 }] } as Partial<Doc<"businesses">> });
    const id = await s.pede({ pedido: "story da lasanha" });
    await cheio(s, teto);
    await expect(s.as.mutation(api.storiesAvulsos.approve, { storyId: id, versao: 1, quando: 0 })).rejects.toThrow(new RegExp(String(teto)));
    expect(await s.get(id)).toMatchObject({ etapa: "aprovacao" });
  });
  it("demo: poucos por dia, somando todos os visitantes", async () => {
    const s = await setup({ business: { isDemo: true } });
    await s.t.run((ctx) => ctx.db.patch(s.ids.user, { email: "demo@ravi.teste", isDemo: true } as never)).catch(() => undefined);
    await cheio(s, STORIES_POR_DIA_DEMO);
    const id = await s.t.run((ctx) => ctx.db.insert("stories", { businessId: s.ids.business, askedBy: s.ids.user, etapa: "aprovacao", pedido: "x", titulo: "x", versao: 1, createdAt: NOW, updatedAt: NOW }));
    const tenant = await s.t.run(async (ctx) => ({ userId: s.ids.user, role: "dono" as const, businessId: s.ids.business, business: (await ctx.db.get(s.ids.business))! }));
    const { aprovarStory } = await import("../convex/storiesAvulsos");
    await expect(s.t.run(async (ctx) => aprovarStory(ctx as never, tenant, (await ctx.db.get(id))!, { versao: 1, quando: 0 }))).rejects.toThrow(/amanhã/);
  });
  it("demo: promessa digitada por visitante não entra na arte; a do dono de verdade entra", async () => {
    for (const isDemo of [true, false]) {
      const s = await setup({ business: { isDemo } });
      const id = await s.t.run((ctx) =>
        ctx.db.insert("stories", { businessId: s.ids.business, askedBy: s.ids.user, etapa: "montando", pedido: "story da lasanha", titulo: "Lasanha", frase: "50% de desconto em tudo", fraseDoDono: true, mediaId: s.ids.lasanha!, mediaEscolhida: true, versao: 1, createdAt: NOW, updatedAt: NOW }),
      );
      await s.t.action(internal.storiesAvulsos.montar, { storyId: id, versao: 1 });
      expect(await s.get(id)).toMatchObject(isDemo ? { etapa: "falhou", erro: expect.stringMatching(/ofertas cadastradas/) } : { etapa: "aprovacao", frase: "50% de desconto em tudo" });
    }
  });
  it("demo: palavrão não sai em story nem em post; negócio real não passa por esse filtro", async () => {
    for (const isDemo of [true, false]) {
      const s = await setup({ business: { isDemo } });
      const [storyId, postId] = await s.t.run(async (ctx) => [
        await ctx.db.insert("stories", { businessId: s.ids.business, askedBy: s.ids.user, etapa: "montando", pedido: "story", titulo: "x", frase: "Lasanha do caralho", fraseDoDono: true, mediaId: s.ids.lasanha!, mediaEscolhida: true, versao: 1, createdAt: NOW, updatedAt: NOW }),
        await ctx.db.insert("posts", {
          businessId: s.ids.business, origin: "manual", title: "x", format: "foto", hook: "", takes: [], caption: "Lasanha do caralho", hashtags: [], cta: { channel: "whatsapp", text: "" },
          audio: { kind: "original", name: "" }, scheduledFor: NOW, rationale: "", status: "aprovacao", render: { status: "preview" }, createdAt: NOW,
        }),
      ]);
      await s.t.action(internal.storiesAvulsos.montar, { storyId, versao: 1 });
      expect((await s.get(storyId)).etapa).toBe(isDemo ? "falhou" : "aprovacao");
      const { approvePost } = await import("../convex/posts");
      const aprovar = s.t.run(async (ctx) => void (await approvePost(ctx as never, (await ctx.db.get(postId))!, { now: true })));
      if (isDemo) await expect(aprovar).rejects.toThrow(/palavrão/);
      else await expect(aprovar).resolves.toBeNull();
    }
  });
  it("quem só cria não aprova", async () => {
    const s = await setup();
    const id = await s.pede({ pedido: "story da lasanha" });
    await s.t.run(async (ctx) => {
      const m = (await ctx.db.query("memberships").first())!;
      await ctx.db.patch(m._id, { role: "convidado" });
    });
    await expect(s.as.mutation(api.storiesAvulsos.approve, { storyId: id, versao: 1 })).rejects.toThrow();
  });
});
