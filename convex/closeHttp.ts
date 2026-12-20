// HTTP actions do Ravi Close. Assim como os cliques, não são públicas de fato: só o servidor Next
// com LINKS_SECRET chama estas rotas. Dados de comprador chegam já minimizados e o IP nunca aparece.
import { corta } from "./lib/text";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { safeEqual } from "./lib/clicks";

function authorized(req: Request): boolean {
  const expected = process.env.LINKS_SECRET;
  const got = req.headers.get("x-links-secret") ?? "";
  return Boolean(expected) && safeEqual(got, expected!);
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function body(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const data = (await req.json()) as Record<string, unknown>;
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

const str = (value: unknown, max: number) => (typeof value === "string" ? corta(value, max) : undefined);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

export const storeHttp = httpAction(async (ctx, req) => {
  if (!authorized(req)) return json(null, 401);
  const url = new URL(req.url);
  const slug = url.searchParams.get("slug") ?? "";
  const previewToken = url.searchParams.get("previa") ?? undefined;
  const business = await ctx.runQuery(internal.close.storeRecordBySlug, { slug: corta(slug, 80) });
  if (business) await ctx.runMutation(internal.catalog.ensurePublicIds, { businessId: business._id });
  return json(await ctx.runQuery(internal.close.publicStore, { slug: corta(slug, 80), previewToken: previewToken?.slice(0, 64) }));
});

export const orderHttp = httpAction(async (ctx, req) => {
  if (!authorized(req)) return json(null, 401);
  const code = new URL(req.url).searchParams.get("code") ?? "";
  return json(await ctx.runQuery(internal.close.orderByCode, { code: corta(code, 24) }));
});

export const checkoutHttp = httpAction(async (ctx, req) => {
  if (!authorized(req)) return json({ ok: false, error: "não autorizado" }, 401);
  const input = await body(req);
  if (!input) return json({ ok: false, error: "pedido inválido" }, 400);
  return json(
    await ctx.runAction(internal.close.createPublicCheckout, {
      slug: str(input.slug, 80) ?? "",
      itemId: str(input.itemId, 80) ?? "",
      quantity: num(input.quantity),
      chargeType: input.chargeType === "sinal" ? "sinal" : "total",
      buyerName: str(input.buyerName, 80),
      buyerContact: str(input.buyerContact, 120),
      sessionToken: str(input.sessionToken, 80),
      linkCode: str(input.linkCode, 24),
      visitor: str(input.visitor, 32),
      sourceChannel: str(input.sourceChannel, 40),
      utmSource: str(input.utmSource, 80),
      utmMedium: str(input.utmMedium, 80),
      utmCampaign: str(input.utmCampaign, 80),
    }),
  );
});

export const walletLinkPreviewHttp = httpAction(async (ctx, req) => {
  if (!authorized(req)) return json(null, 401);
  const code = new URL(req.url).searchParams.get("code") ?? "";
  return json(await ctx.runQuery(internal.close.walletLinkPreview, { code: corta(code, 80) }));
});

export const walletLinkHttp = httpAction(async (ctx, req) => {
  if (!authorized(req)) return json({ ok: false, error: "não autorizado" }, 401);
  const input = await body(req);
  if (!input) return json({ ok: false, error: "pedido inválido" }, 400);
  return json(
    await ctx.runAction(internal.close.completeWalletLinkAction, {
      code: str(input.code, 80) ?? "",
      address: str(input.address, 80) ?? "",
      signature: str(input.signature, 140) ?? "",
    }),
  );
});

export const verifyHttp = httpAction(async (ctx, req) => {
  if (!authorized(req)) return json(null, 401);
  const input = await body(req);
  const code = str(input?.code, 24) ?? "";
  if (!code) return json(null, 400);
  return json(await ctx.runAction(internal.close.verifyByCode, { code }));
});

export const buyerMessageHttp = httpAction(async (ctx, req) => {
  if (!authorized(req)) return json({ ok: false, error: "não autorizado" }, 401);
  const input = await body(req);
  if (!input) return json({ ok: false, error: "mensagem inválida" }, 400);
  return json(
    await ctx.runAction(internal.salesAgent.sendBuyerMessage, {
      slug: str(input.slug, 80) ?? "",
      sessionToken: str(input.sessionToken, 80),
      itemId: str(input.itemId, 80),
      orderCode: str(input.orderCode, 24),
      visitor: str(input.visitor, 32),
      text: str(input.text, 600) ?? "",
    }),
  );
});

export const buyerConversationHttp = httpAction(async (ctx, req) => {
  if (!authorized(req)) return json(null, 401);
  const session = new URL(req.url).searchParams.get("session") ?? "";
  return json(await ctx.runQuery(internal.salesAgent.publicConversation, { sessionToken: corta(session, 80) }));
});
