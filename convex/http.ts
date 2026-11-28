// Roteador HTTP do deployment (o convex/ingest/http.ts é só um helper de fetch, não um router).
import { httpRouter } from "convex/server";
import { auth } from "./auth";

const http = httpRouter();

auth.addHttpRoutes(http);

export default http;
