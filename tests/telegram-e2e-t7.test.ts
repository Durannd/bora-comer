// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// QA-T7 · achados do QA do chat (C01..C05), ponta a ponta no banco (convex-test, Gemini roteirizado);
// o mesmo roteiro roda com o modelo real em tests/eval/t7-chat.eval.test.ts.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
const YUKI = 720001;

type Part = Record<string, unknown>;
/** Uma volta do modelo: recebe o corpo do pedido (para ler os resultados das ferramentas) e devolve as partes. */
type Turn = (body: { contents: Array<{ role: string; parts: Part[] }> }) => Part[];

const call = (name: string, args: Record<string, unknown>): Part => ({ functionCall: { name, args } });
const text = (t: string): Part => ({ text: t });
function mockWorld(script: Turn[]) {
  const tg: Array<{ method: string; body: Record<string, unknown> }> = [];
  const gemini: Array<Parameters<Turn>[0]> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (url.startsWith("https://generativelanguage.googleapis.com/")) {
        // Só o copiloto manda `tools`; o resto (transcrição do áudio) recebe o JSON da transcrição.
        const parts = body.tools
          ? (gemini.push(body), (script.shift() ?? (() => [text("Certo.")]))(body))
          : [text(JSON.stringify({ texto: "Acabou o pão de alho." }))];
        const payload = { candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }] };
        if (url.includes(":streamGenerateContent"))
          return new Response(`data: ${JSON.stringify(payload)}\n\n`, { headers: { "content-type": "text/event-stream" } });
        return Response.json(payload);
      }
      if (url.startsWith(`https://api.telegram.org/file/bot${TOKEN}/`))
        return new Response(new Uint8Array([0x4f, 0x67, 0x67, 0x53]), { headers: { "content-type": "audio/ogg" } });
      const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
      if (!m || m[1] !== TOKEN) return Response.json({ ok: false }, { status: 401 });
      tg.push({ method: m[2], body });
      if (m[2] === "getFile") return Response.json({ ok: true, result: { file_id: body.file_id, file_size: 4, file_path: "voice/f.oga" } });
      return Response.json({ ok: true, result: { message_id: tg.length } });
    }),
  );
  const sent = () => tg.filter((c) => c.method === "sendMessage");
  const texts = (chat?: number) =>
    sent()
      .filter((c) => chat === undefined || String(c.body.chat_id) === String(chat))
      .map((c) => String(c.body.text));
  /** callback_data do último botão "Confirmar" enviado. */
  const confirmData = () => {
    const kb = sent()
      .map((c) => c.body.reply_markup as { inline_keyboard?: Array<Array<{ text: string; callback_data: string }>> } | undefined)
      .filter((r) => r?.inline_keyboard)
      .at(-1);
    return kb?.inline_keyboard?.flat().find((b) => b.text.includes("Confirmar") || b.text.includes("Sim, pode"))?.callback_data;
  };
  /** callback_data do último botão cujo texto bate (P1: as opções do cartão de aprovação). */
  const buttonData = (re: RegExp) => {
    for (const c of [...sent()].reverse()) {
      const kb = (c.body.reply_markup as { inline_keyboard?: Array<Array<{ text: string; callback_data: string }>> } | undefined)?.inline_keyboard;
      const b = kb?.flat().find((x) => re.test(x.text));
      if (b) return b.callback_data;
    }
    return undefined;
  };
  const buttons = () =>
    sent().flatMap((c) =>
      ((c.body.reply_markup as { inline_keyboard?: Array<Array<{ text: string }>> } | undefined)?.inline_keyboard ?? []).flat().map((b) => b.text),
    );
  return { tg, gemini, texts, confirmData, buttonData, buttons };
}

let seq = 5000;
const nowSec = () => Math.floor(Date.now() / 1000);
const msg = (extra: Record<string, unknown>, who = YUKI) => ({
  update_id: ++seq,
  message: {
    message_id: seq,
    from: { id: who, is_bot: false, first_name: "Yuki" },
    chat: { id: who, type: "private" },
    date: nowSec(),
    ...extra,
  },
});
const click = (data: string, who = YUKI) => ({
  update_id: ++seq,
  callback_query: {
    id: `cb-${seq}`,
    from: { id: who, is_bot: false, first_name: "Yuki" },
    message: { message_id: 1, chat: { id: who, type: "private" }, date: nowSec() },
    data,
  },
});

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const demoUser = await ctx.db.insert("users", { email: "demo@bocaaboca.app" });
    const guest = await ctx.db.insert("users", { isAnonymous: true });
    const business = await ctx.db.insert("businesses", {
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
      slug: "bora-comer",
      name: "Bora Comer",
      isDemo: true,
    });
    await ctx.db.insert("memberships", { userId: demoUser, businessId: business, role: "equipe", createdAt: now });
    await ctx.db.insert("memberships", { userId: guest, businessId: business, role: "convidado", createdAt: now });
    for (let i = 0; i < 3; i++)
      await ctx.db.insert("media", {
        businessId: business,
        filename: `f${i}.jpg`,
        contentType: "image/jpeg",
        kind: "image",
        status: "pronto",
        createdAt: now,
      });
    const post = (title: string, status: "aprovacao" | "agendado") =>
      ctx.db.insert("posts", {
        businessId: business,
        origin: "manual",
        title,
        format: "foto",
        hook: "",
        takes: [],
        caption: "Smash duplo hoje",
        hashtags: [],
        cta: { channel: "whatsapp", text: "" },
        audio: { kind: "original", name: "" },
        scheduledFor: now + 2 * 86400000,
        rationale: "",
        status,
        render: { status: "preview" },
        createdAt: now,
      });
    return {
      demoUser,
      guest,
      business,
      pending: await post("Smash da semana", "aprovacao"),
      pending2: await post("Batata rústica", "aprovacao"),
      scheduled: await post("Noite do hambúrguer", "agendado"),
    };
  });
  return { t, ids };
}
type T = Awaited<ReturnType<typeof setup>>["t"];

const send = (t: T, body: unknown) =>
  t.fetch("/telegram/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
    body: JSON.stringify(body),
  });
const drain = (t: T) => t.finishAllScheduledFunctions(() => vi.runAllTimers());

/** Yuki vincula o Telegram com um código gerado na sessão de CONVIDADO (o caso real). */
async function linkAsGuest(t: T, ids: Awaited<ReturnType<typeof setup>>["ids"], who = YUKI) {
  const { link } = await t
    .withIdentity({ subject: `${ids.guest}|sessao-guest` })
    .mutation(api.telegram.createLinkCode, { businessId: ids.business });
  await send(t, msg({ text: `/start ${new URL(link).searchParams.get("start")}` }, who));
  await drain(t);
}

const ENV = { ...process.env };
beforeEach(() => {
  vi.useFakeTimers();
  process.env.GEMINI_API_KEY = "chave-de-teste";
  process.env.COPILOT_THINKING_LEVEL = "off";
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
  process.env.TELEGRAM_BOT_USERNAME = "@BocaTesteBot";
  process.env.DAILY_BUDGET_UNITS = "300";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

const CAPTION =
  "Smash duplo na chapa com pão de batata, cheddar derretido e cebola caramelizada. Saindo hoje no Bora Comer, do jeito que Curitiba gosta. Peça pelo WhatsApp!";
const hasConfirm = (w: ReturnType<typeof mockWorld>, from: number) =>
  w.tg.slice(from).some((c) =>
    ((c.body.reply_markup as { inline_keyboard?: Array<Array<{ text: string }>> } | undefined)?.inline_keyboard ?? [])
      .flat()
      .some((b) => /Confirmar/.test(b.text)),
  );
const GENERIC = /posts esperando|responder avalia|avalia[çc][õo]es novas|pr[óo]ximo post|melhor hor[áa]rio|criar um reel|post para hoje|o que eu fa[çc]o hoje|meus n[úu]meros/i;
const lastButtons = (w: ReturnType<typeof mockWorld>) => {
  const kb = w.tg
    .filter((c) => c.method === "sendMessage")
    .map((c) => (c.body.reply_markup as { inline_keyboard?: Array<Array<{ text: string }>> } | undefined)?.inline_keyboard)
    .filter(Boolean)
    .at(-1);
  return (kb ?? []).flat().map((b) => b.text);
};
const jobs = (t: T) => t.run((ctx) => ctx.db.query("copilotJobs").collect());
const autonomyOn = (t: T, ids: Awaited<ReturnType<typeof setup>>["ids"]) =>
  t.run(async (ctx) => {
    const m = (await ctx.db.query("memberships").collect()).find((x) => x.userId === ids.demoUser)!;
    await ctx.db.patch(m._id, { role: "dono" });
    await ctx.db.insert("ownerPrefs", {
      businessId: ids.business,
      userId: ids.demoUser,
      autonomy: { post: "automatico", reel: "automatico", carrossel: "automatico" },
      updatedAt: Date.now(),
    });
  });

describe("QA-T7: achados do chat no Telegram", () => {
  it("C01 · editar_legenda deu erro (oferta não cadastrada): o texto não diz 'Adicionei', diz o porquê e oferece cadastrar", async () => {
    const { t, ids } = await setup();
    await t.run((ctx) => ctx.db.patch(ids.pending, { caption: CAPTION }));
    const w = mockWorld([
      () => [call("editar_legenda", { post_id: ids.pending, acrescentar: "50% off hoje!" })],
      () => [text('Adicionei o "50% off hoje" na legenda do Smash da semana. Ficou ótimo!')],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "coloca na legenda que é 50% off hoje" }));
    await drain(t);
    const last = w.texts(YUKI).at(-1)!;
    expect(last).not.toMatch(/Adicionei/);
    expect(last).toMatch(/Não pus “50% off” na legenda porque 50% off não está nas suas ofertas cadastradas/);
    expect(last).toMatch(/Quer cadastrar essa oferta\?/);
    expect(last).not.toMatch(/Obs\./);
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))!.caption).toBe(CAPTION);
    // Pergunta de sim/não: Sim / Não, nunca os atalhos genéricos.
    expect(lastButtons(w)).toEqual(["Sim", "Não"]);
  });

  it("C01 · edição que deu certo continua dizendo o que mudou", async () => {
    const { t, ids } = await setup();
    await t.run((ctx) => ctx.db.patch(ids.pending, { caption: CAPTION }));
    const w = mockWorld([
      () => [call("editar_legenda", { post_id: ids.pending, acrescentar: "Peça já pelo iFood." })],
      () => [text("Adicionei a chamada do iFood na legenda.")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "acrescenta na legenda peça já pelo ifood" }));
    await drain(t);
    expect(w.texts(YUKI).join("\n")).toMatch(/Adicionei a chamada do iFood/);
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))!.caption).toMatch(/iFood/);
  });

  it("C02 · 'nao entendi' explica de novo com os botões (sem o modelo) e 'pode' aceita a sugestão", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("criar_rascunho_post", { tema: "pão de queijo" })], () => [text("Pronto.")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "faz um post do pao de queijo" }));
    await drain(t);
    expect(lastButtons(w)).toEqual(["Fazer carrossel", "Fazer post de foto"]);
    const calls = w.gemini.length;
    await send(t, msg({ text: "nao entendi" }));
    await drain(t);
    expect(w.gemini.length).toBe(calls);
    expect(w.texts(YUKI).at(-1)).toMatch(/^Explico rapidinho: Carrossel são várias fotos[\s\S]*A Nina sugere carrossel/);
    expect(lastButtons(w)).toEqual(["Fazer carrossel", "Fazer post de foto"]);
    const from = w.tg.length;
    await send(t, msg({ text: "pode" }));
    await drain(t);
    expect(w.gemini.length).toBe(calls);
    expect(hasConfirm(w, from)).toBe(true);
    const card = (await t.run((ctx) => ctx.db.query("chatMessages").collect())).filter((m) => m.pendingAction).at(-1)!.pendingAction!;
    expect(JSON.parse(card.args).extras?.format).toBe("carrossel");
    expect(await jobs(t)).toHaveLength(0);
  });

  for (const yes of ["ta bom", "e agora?", "qualquer um", "sim"])
    it(`C02 · '${yes}' logo depois da sugestão aceita o sugerido`, async () => {
      const { t, ids } = await setup();
      const w = mockWorld([() => [call("criar_rascunho_post", { tema: "pão de queijo" })], () => [text("Pronto.")]]);
      await linkAsGuest(t, ids);
      await send(t, msg({ text: "faz um post do pao de queijo" }));
      await drain(t);
      const from = w.tg.length;
      await send(t, msg({ text: yes }));
      await drain(t);
      expect(hasConfirm(w, from)).toBe(true);
    });

  it("C02/C04 · nunca 3 vezes a mesma pergunta: na 3ª vai o sugerido num cartão, mesmo com autonomia (nada gerado sozinho)", async () => {
    const { t, ids } = await setup();
    await autonomyOn(t, ids);
    const w = mockWorld([() => [call("criar_rascunho_post", { tema: "pão de queijo" })], () => [text("Pronto.")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "faz um post do pao de queijo" }));
    await drain(t);
    await send(t, msg({ text: "nao entendi" }));
    await drain(t);
    const from = w.tg.length;
    await send(t, msg({ text: "como assim?" }));
    await drain(t);
    expect(w.texts(YUKI).slice(-2).join("\n")).toMatch(/Vou de carrossel, que a Nina sugeriu \(dá para mudar depois\)/);
    expect(hasConfirm(w, from)).toBe(true);
    expect(await jobs(t)).toHaveLength(0);
  });

  it("C04 · com autonomia, 'publica agora' depois da pergunta de formato não pula a escolha", async () => {
    const { t, ids } = await setup();
    await autonomyOn(t, ids);
    const w = mockWorld([() => [call("criar_rascunho_post", { tema: "smash" })], () => [text("Pronto.")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "faz um post do smash" }));
    await drain(t);
    const calls = w.gemini.length;
    await send(t, msg({ text: "publica agora" }));
    await drain(t);
    expect(w.gemini.length).toBe(calls);
    expect(await jobs(t)).toHaveLength(0);
    expect(w.texts(YUKI).at(-1)).toMatch(/preciso saber o formato: carrossel ou post de foto\?[\s\S]*só sai depois que você aprovar/);
    expect(lastButtons(w)).toEqual(["Fazer carrossel", "Fazer post de foto"]);
  });

  it("C04 · com a pergunta aberta, o modelo escolhendo o formato sozinho volta à pergunta (autonomia não gera)", async () => {
    const { t, ids } = await setup();
    await autonomyOn(t, ids);
    const w = mockWorld([
      () => [call("criar_rascunho_post", { tema: "smash" })],
      () => [call("criar_rascunho_post", { tema: "smash", formato: "reel" })],
      () => [text("A Nina já está criando o Reel. Assim que ela terminar, eu mesmo faço a publicação!")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "faz um post do smash" }));
    await drain(t);
    await send(t, msg({ text: "bota pra rodar logo que hoje tem movimento" }));
    await drain(t);
    expect(await jobs(t)).toHaveLength(0);
    expect(w.texts(YUKI).join("\n")).not.toMatch(/eu mesmo faço a publicação/);
    expect(lastButtons(w).some((b) => /^Fazer /.test(b))).toBe(true);
  });

  it("C03 · 'qual você quer publicar?' leva os posts como botões, sem atalhos genéricos nem 'diga o número'", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [call("posts_e_metricas", {})],
      () => [text("Tem dois posts esperando seu OK. Qual você quer publicar agora?\n1. Smash da semana\n2. Batata rústica\nÉ só me dizer o número.")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "publica um agora" }));
    await drain(t);
    expect(lastButtons(w)).toEqual(["Smash da semana", "Batata rústica"]);
    expect(lastButtons(w).some((b) => GENERIC.test(b))).toBe(false);
    expect(w.texts(YUKI).at(-1)).not.toMatch(/n[úu]mero/);
    // O toque no post abre o cartão de quando publicar.
    await send(t, click(w.buttonData(/^Batata rústica$/)!));
    await drain(t);
    expect(w.buttons().slice(-3)[0]).toBe("Publicar agora");
  });

  it("C03 + QA-T8 · 'Quer que eu aprove o Smash?' leva o botão de aprovar, não Sim/Não nem atalhos genéricos", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("posts_e_metricas", {})], () => [text("Boa! Quer que eu aprove o Smash da semana agora?")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "ta bom" }));
    await drain(t);
    expect(lastButtons(w)[0]).toBe("Publicar agora");
    expect(lastButtons(w)).not.toContain("Sim");
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.status).toBe("aprovacao");
  });

  it("QA-T8 · 'ta bom' depois da prévia: o modelo tentou aprovar (barrado) e sai o cartão de aprovar", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("aprovar_post", { post_id: ids.pending })], () => [text("Anotado!")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "ta bom" }));
    await drain(t);
    expect(w.texts(YUKI).join("\n")).toMatch(/Quer aprovar “Smash da semana”\?/);
    expect(lastButtons(w)[0]).toBe("Publicar agora");
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.status).toBe("aprovacao");
  });

  it("QA-T8 · pergunta de sim/não que não é aprovar continua com Sim/Não", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("posts_e_metricas", {})], () => [text("Quer que eu peça à Nina um post novo?")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "e agora" }));
    await drain(t);
    expect(lastButtons(w)).toEqual(["Sim", "Não"]);
  });

  it("C05 · 'troca a música' sem a Página: 1 linha do porquê, o caminho em Ajustes e o som original", async () => {
    const { t, ids } = await setup();
    process.env.APP_URL = "https://boca.teste";
    const reel = await t.run(async (ctx) => {
      const p = (await ctx.db.get(ids.pending))!;
      const { _id, _creationTime, ...base } = p;
      void _id;
      void _creationTime;
      return ctx.db.insert("posts", { ...base, title: "Bastidores da chapa", format: "reel", render: { status: "pronto", url: "https://x/v.mp4" } });
    });
    const w = mockWorld([
      () => [call("trocar_musica", { post_id: reel, musica: "proxima" })],
      () => [text("Não consigo trocar a música por aqui.")],
      () => [text("Não consigo adicionar narração. Como a integração com o Facebook está desligada, o Reel vai sair com o som original. Quer mudar mais alguma coisa?")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "troca a musica do bastidores" }));
    await drain(t);
    const last = w.texts(YUKI).at(-1)!;
    expect(last).toMatch(/conecte o Instagram da loja/);
    expect(last).toMatch(/https:\/\/boca\.teste\/configuracoes/);
    expect(last).toMatch(/sai com o som original/);
    expect(w.gemini.length).toBe(1);
    await send(t, msg({ text: "coloca narração nele" }));
    await drain(t);
    expect(w.texts(YUKI).at(-1)).not.toMatch(/Facebook/);
  });

  it("C18 · 'coloca narração' não vira troca de título e o texto não diz que adicionou", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [call("editar_post", { post_id: ids.pending, titulo: "Smash da semana com narração" })],
      () => [text('Adicionei a narração ao post "Smash da semana".')],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "coloca narração no smash da semana" }));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))!.title).toBe("Smash da semana");
    expect(w.texts(YUKI).at(-1)).not.toMatch(/Adicionei/);
  });

  it("C06 · resposta com 'por nossa conta' leva o aviso de brinde no cartão e não sai sozinha com autonomia", async () => {
    const { t, ids } = await setup();
    await autonomyOn(t, ids);
    await t.run(async (ctx) => {
      const pref = (await ctx.db.query("ownerPrefs").collect())[0];
      await ctx.db.patch(pref._id, { autonomy: { ...pref.autonomy, resposta_negativa: "automatico" }, autonomySince: Date.now() - 60000 });
    });
    const sig = await t.run((ctx) =>
      ctx.db.insert("signals", {
        businessId: ids.business,
        source: "ifood",
        kind: "review",
        author: "Rui",
        rating: 2,
        text: "Chegou frio",
        date: Date.now(),
        analyzed: true,
        alertEligible: true,
      }),
    );
    const w = mockWorld([
      () => [call("aprovar_resposta", { avaliacao_id: sig, texto: "Poxa, sentimos muito. A próxima é por nossa conta! Chama a gente no WhatsApp." })],
      () => [text("Posso enviar essa resposta?")],
    ]);
    await linkAsGuest(t, ids);
    const from = w.tg.length;
    await send(t, msg({ text: "responde a avaliação ruim dizendo que a proxima é por nossa conta" }));
    await drain(t);
    expect(hasConfirm(w, from)).toBe(true);
    expect(w.texts(YUKI).join("\n")).toMatch(/promete um brinde \(“por nossa conta”\) que não está nas suas ofertas cadastradas/);
    expect((await t.run((ctx) => ctx.db.get(sig)))!.replyStatus).not.toBe("aprovada");
  });

  it("C12 · formato dito há pouco ('quero um carrossel'): mensagem solta não reabre a pergunta de formato", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [call("criar_rascunho_post", { tema: "brunch de domingo", formato: "carrossel" })],
      () => [text("Posso pedir o carrossel à Nina?")],
      () => [call("criar_rascunho_post", { tema: "brunch de domingo" })],
      () => [text("Posso pedir à Nina?")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "quero um carrossel do brunch de domingo" }));
    await drain(t);
    await send(t, msg({ text: "liberou limite" }));
    await drain(t);
    expect(w.texts(YUKI).join("\n")).not.toMatch(/Minha sugestão é/);
    expect(w.buttons().some((b) => /^Fazer /.test(b))).toBe(false);
  });
});

