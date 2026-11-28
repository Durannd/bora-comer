// Roteador HTTP do deployment (o convex/ingest/http.ts é só um helper de fetch, não um router).
import { httpRouter } from "convex/server";
import { auth } from "./auth";
import { previewHttp, recordClickHttp } from "./linksHttp";

const http = httpRouter();

auth.addHttpRoutes(http);

// Link de WhatsApp rastreado: só o route handler do Next (com LINKS_SECRET) chama estas rotas.
http.route({ path: "/clicks/record", method: "POST", handler: recordClickHttp });
http.route({ path: "/clicks/preview", method: "GET", handler: previewHttp });

export default http;
