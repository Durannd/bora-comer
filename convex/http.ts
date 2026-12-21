// Roteador HTTP do deployment (o convex/ingest/http.ts é só um helper de fetch, não um router).
import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { previewHttp, recordClickHttp } from "./linksHttp";
import { buyerConversationHttp, buyerMessageHttp, checkoutHttp, orderHttp, storeHttp, verifyHttp, walletLinkHttp, walletLinkPreviewHttp } from "./closeHttp";
import { googleCallbackHttp } from "./googleAvaliacoes";
import { instagramCallbackHttp } from "./oauth";
import { telegramWebhookHttp } from "./telegramHttp";
import { whatsappVerifyHttp, whatsappWebhookHttp } from "./whatsappHttp";

const http = httpRouter();

auth.addHttpRoutes(http);

// Link de WhatsApp rastreado: só o route handler do Next (com LINKS_SECRET) chama estas rotas.
http.route({ path: "/clicks/record", method: "POST", handler: recordClickHttp });
http.route({ path: "/clicks/preview", method: "GET", handler: previewHttp });

// Ravi Close: loja/checkout/comprador passam pelo proxy server-side do Next (mesmo LINKS_SECRET).
http.route({ path: "/close/store", method: "GET", handler: storeHttp });
http.route({ path: "/close/order", method: "GET", handler: orderHttp });
http.route({ path: "/close/checkout", method: "POST", handler: checkoutHttp });
http.route({ path: "/close/verify", method: "POST", handler: verifyHttp });
http.route({ path: "/close/wallet-link", method: "POST", handler: walletLinkHttp });
http.route({ path: "/close/wallet-link", method: "GET", handler: walletLinkPreviewHttp });
http.route({ path: "/close/message", method: "POST", handler: buyerMessageHttp });
http.route({ path: "/close/conversation", method: "GET", handler: buyerConversationHttp });

// Copiloto no WhatsApp (Meta Cloud API): GET = handshake (verify token), POST = eventos assinados (app secret).
http.route({ path: "/whatsapp/webhook", method: "GET", handler: whatsappVerifyHttp });
http.route({ path: "/whatsapp/webhook", method: "POST", handler: whatsappWebhookHttp });

// Copiloto no Telegram (Bot API): só POST com o header X-Telegram-Bot-Api-Secret-Token certo.
http.route({ path: "/telegram/webhook", method: "POST", handler: telegramWebhookHttp });

// Callback público do OAuth da Meta: segurança pelo state persistido de uso único, não por sessão.
http.route({ path: "/oauth/instagram/callback", method: "GET", handler: instagramCallbackHttp });
http.route({ path: "/oauth/google/callback", method: "GET", handler: googleCallbackHttp });

export default http;
