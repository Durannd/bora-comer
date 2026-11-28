// Inventário de funções públicas: TODA função exposta ao cliente passa por um wrapper de tenancy
// (convex/lib/tenancy) — a não ser as poucas da allowlist, que fazem a própria verificação.
// Se este teste falhar, você criou um `query(`/`mutation(`/`action(` cru ou mudou o papel exigido:
// use tenantQuery/tenantMutation/tenantAction (com businessId) ou docQuery/docMutation/docAction (com o id
// de um documento do tenant) e atualize a tabela abaixo de propósito.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "convex");

/** Funções públicas cruas permitidas (verificam login/membership por conta própria). */
const RAW_ALLOWLIST = new Set([
  "tenancy.me",
  "tenancy.myBusinesses",
  "tenancy.joinDemo",
  "tenancy.createBusiness",
  "businesses.bySlug", // devolve o negócio só para membros (null caso contrário)
  "seed.resetDemo", // ops: ADMIN_TOKEN obrigatório (falha fechada)
]);

/**
 * HTTP actions permitidas (além das rotas do Convex Auth). Não têm usuário: cada uma exige o segredo
 * compartilhado LINKS_SECRET (só no servidor da Vercel e no Convex), falha fechada sem ele e só chama
 * funções internas que devolvem o destino do link — nunca dados do negócio.
 */
const HTTP_ALLOWLIST = new Set([
  "linksHttp.recordClickHttp", // POST /clicks/record: conta o clique do /r/<code> (visitante já vem em hash)
  "linksHttp.previewHttp", // GET /clicks/preview: nome público + mensagem, só para link ativo do tenant demo
  // Webhook do WhatsApp (Meta): sem LINKS_SECRET, cada um tem a própria guarda (ver WEBHOOK_GUARDS).
  "whatsappHttp.whatsappVerifyHttp", // GET /whatsapp/webhook: só devolve o hub.challenge com o verify token certo
  "whatsappHttp.whatsappWebhookHttp", // POST /whatsapp/webhook: só aceita corpo assinado (X-Hub-Signature-256)
]);
// Rotas do router de topo (o webhook do WhatsApp tem GET e POST no mesmo caminho).
const HTTP_ROUTES = ["/clicks/record", "/clicks/preview", "/whatsapp/webhook", "/whatsapp/webhook"];
/** Guarda obrigatória no começo das HTTP actions que não usam o LINKS_SECRET. */
const WEBHOOK_GUARDS: Record<string, string> = {
  "whatsappHttp.whatsappVerifyHttp": "verifyHandshake(",
  "whatsappHttp.whatsappWebhookHttp": "if (!(await verifySignature(raw",
};

type Access = "read" | "write" | "staff" | "owner" | "authed" | "raw" | "http";

/**
 * Classificação de todas as funções públicas. read/write = qualquer membro (convidado da demo incluso;
 * as caras consomem o orçamento do negócio); staff = dono + equipe; owner = só o dono;
 * authed = só login (sem negócio); raw = allowlist acima.
 */
const CLASSIFICATION: Record<string, Access> = {
  "businesses.bySlug": "raw",
  "businesses.update": "staff",
  "knowledge.list": "read",
  "knowledge.add": "staff",
  "knowledge.remove": "staff",
  "actions.list": "read",
  "actions.toggle": "write",
  "actions.toggleStep": "write",
  "actions.delegate": "write",
  "competitors.list": "read",
  "maya.startCycle": "write",
  "maya.runAgent": "write",
  "nina.createPost": "write",
  "media.generateUploadUrl": "authed",
  "media.create": "write",
  "media.list": "read",
  "media.count": "read",
  "media.remove": "staff",
  "media.reanalyze": "write",
  "signals.list": "read",
  "signals.stats": "read",
  "signals.approveReply": "write",
  "copilot.threads": "read",
  "copilot.messages": "read",
  "copilot.send": "write",
  "copilot.confirmAction": "authed",
  "ingest/store.reputation": "read",
  "ingest/store.recentRuns": "read",
  "ingest/store.latestSeo": "read",
  "trends.list": "read",
  "trends.dismiss": "write",
  "trends.restore": "write",
  "seed.resetDemo": "raw",
  "ingest/sync.runAll": "staff",
  "ingest/sync.runProvider": "staff",
  "insights.list": "read",
  "impact.workSaved": "read",
  "instagram.latest": "read",
  "instagram.setAutoPublish": "staff",
  "instagram.syncNow": "staff",
  "parcerias.list": "read",
  "parcerias.dismiss": "write",
  "parcerias.restore": "write",
  "parcerias.discover": "write",
  "parcerias.writeBrief": "write",
  "runs.recent": "read",
  "reports.list": "read",
  "reports.sendNow": "staff",
  "posts.list": "read",
  "posts.updateDraft": "write",
  "posts.saveSlides": "write",
  "posts.approve": "write",
  "posts.reject": "write",
  "posts.publishNow": "staff",
  "posts.setSlideImages": "write",
  "posts.setVideoRender": "staff",
  "posts.learningsFor": "read",
  "integrations.status": "authed",
  "integrations.saveCredential": "owner",
  "integrations.connections": "read",
  "integrations.disconnect": "owner",
  "vera.latest": "read",
  "vera.start": "write",
  "vera.addToPlan": "write",
  "tenancy.me": "raw",
  "tenancy.myBusinesses": "raw",
  "tenancy.joinDemo": "raw",
  "tenancy.createBusiness": "raw",
  // Ordens de serviço (agente A): o convidado da demo opera a OS (a demo não tem dono); "verificada" é
  // conferida no handler (canTransition: dono, ou convidado só na demo); reevaluateNow só roda na demo.
  "workOrders.list": "read",
  "workOrders.get": "read",
  "workOrders.createFromAction": "write",
  "workOrders.setStatus": "write",
  "workOrders.toggleStep": "write",
  "workOrders.reevaluateNow": "write",
  "links.ensureForPost": "write",
  "links.createForAction": "write",
  "links.ensureBio": "write", // handler exige dono fora da demo (a demo não tem dono)
  "links.setActive": "owner",
  "links.list": "read",
  "links.stats": "read",
  "signals.approveBatch": "write",
  "signals.undoBatch": "write", // handler: só o autor do lote ou o dono, em até 10 min
  "signals.sla": "read",
  "alerts.open": "read",
  "alerts.dismiss": "write",
  "alerts.getSettings": "owner",
  "alerts.saveSettings": "owner",
  "alerts.simulateNegative": "write", // handler exige o tenant demo (isDemo) + 1 a cada 3 min
  // Diário do dia (copiloto): qualquer membro anota; o convidado da demo só vê/apaga as próprias anotações
  // (filtro no handler). O áudio custa 1 unidade e é apagado logo depois da transcrição.
  "diary.today": "read",
  "diary.add": "write",
  "diary.remove": "write",
  "diary.generateAudioUploadUrl": "write",
  "diary.transcribe": "write",
  "linksHttp.recordClickHttp": "http",
  "linksHttp.previewHttp": "http",
  "whatsappHttp.whatsappVerifyHttp": "http",
  "whatsappHttp.whatsappWebhookHttp": "http",
};

const TENANT_WRAPPERS = ["tenantQuery", "tenantMutation", "tenantAction", "docQuery", "docMutation", "docAction"];
const AUTHED_WRAPPERS = ["authedQuery", "authedMutation"];
// Wrapper local derivado de docMutation (posts.ts): `const postMutation = docMutation("posts", "postId")`.
const LOCAL_ALIASES: Record<string, string> = { postMutation: "docMutation" };

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "_generated" || name === "lib" ? [] : files(full);
    return name.endsWith(".ts") ? [full] : [];
  });
}

type Found = { key: string; wrapper: string; roles: string | null };

function scan(): Found[] {
  const out: Found[] = [];
  for (const file of files(ROOT)) {
    const mod = relative(ROOT, file).replace(/\.ts$/, "").replace(/\\/g, "/");
    const src = readFileSync(file, "utf8");
    const re = /export const (\w+) = (\w+)\(/g;
    for (const m of src.matchAll(re)) {
      const [, name, builder] = m;
      if (builder.startsWith("internal")) continue;
      const wrapper = LOCAL_ALIASES[builder] ?? builder;
      const known = ["query", "mutation", "action", "httpAction", ...TENANT_WRAPPERS, ...AUTHED_WRAPPERS];
      if (!known.includes(wrapper)) continue;
      // Papel exigido: `roles: X` logo no começo da definição (antes de `handler`).
      const body = src.slice(m.index!, src.indexOf("handler", m.index!));
      const roles = /roles:\s*(\w+)/.exec(body)?.[1] ?? null;
      out.push({ key: `${mod}.${name}`, wrapper, roles });
    }
  }
  return out;
}

describe("inventário multi-tenant das funções públicas", () => {
  const found = scan();

  it("encontra as funções públicas (sanidade do scanner)", () => {
    expect(found.length).toBeGreaterThanOrEqual(60);
  });

  it("nenhuma query/mutation/action crua fora da allowlist", () => {
    const raw = found.filter((f) => ["query", "mutation", "action"].includes(f.wrapper) && !RAW_ALLOWLIST.has(f.key));
    expect(raw.map((f) => f.key)).toEqual([]);
  });

  it("nenhum httpAction fora da allowlist (protegidos por segredo)", () => {
    expect(found.filter((f) => f.wrapper === "httpAction" && !HTTP_ALLOWLIST.has(f.key)).map((f) => f.key)).toEqual([]);
    for (const key of HTTP_ALLOWLIST) {
      const [mod, name] = key.split(".");
      const src = readFileSync(join(ROOT, `${mod}.ts`), "utf8");
      const body = src.slice(src.indexOf(`export const ${name} = httpAction(`));
      // Toda HTTP action da allowlist passa pela checagem do segredo (ou da assinatura) antes de qualquer coisa.
      if (WEBHOOK_GUARDS[key]) {
        const head = body.slice(0, 500);
        expect(head).toContain(WEBHOOK_GUARDS[key]);
        // Nada de banco antes da guarda.
        expect(head.indexOf("ctx.run")).toSatisfy((i: number) => i === -1 || i > head.indexOf(WEBHOOK_GUARDS[key]));
      } else {
        expect(body.slice(0, 200)).toContain("if (!authorized(req))");
      }
    }
  });

  it("toda função pública está classificada (e só as que existem)", () => {
    const keys = found.map((f) => f.key).sort();
    expect(keys).toEqual(Object.keys(CLASSIFICATION).sort());
  });

  it("o wrapper e o papel batem com a classificação", () => {
    const mismatches: string[] = [];
    for (const f of found) {
      const access = CLASSIFICATION[f.key];
      const tenant = TENANT_WRAPPERS.includes(f.wrapper);
      const ok =
        access === "raw"
          ? RAW_ALLOWLIST.has(f.key)
          : access === "http"
            ? f.wrapper === "httpAction" && HTTP_ALLOWLIST.has(f.key)
            : access === "authed"
              ? AUTHED_WRAPPERS.includes(f.wrapper)
              : access === "staff"
                ? tenant && f.roles === "STAFF"
                : access === "owner"
                  ? tenant && f.roles === "OWNER"
                  : tenant && (f.roles === null || f.roles === "ANY_ROLE");
      if (!ok) mismatches.push(`${f.key}: ${f.wrapper} roles=${f.roles} esperado=${access}`);
    }
    expect(mismatches).toEqual([]);
  });

  it("só os módulos da allowlist importam os builders crus do Convex", () => {
    const allowed = new Set(["tenancy.ts", "businesses.ts", "seed.ts", "lib/tenancy.ts"]);
    const all = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) return name === "_generated" ? [] : all(full);
        return name.endsWith(".ts") ? [full] : [];
      });
    const offenders: string[] = [];
    for (const file of all(ROOT)) {
      const rel = relative(ROOT, file).replace(/\\/g, "/");
      const src = readFileSync(file, "utf8");
      for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*"[./]*_generated\/server"/g)) {
        const names = m[1].split(",").map((n) => n.trim().replace(/^type\s+/, ""));
        if (names.some((n) => ["query", "mutation", "action"].includes(n)) && !allowed.has(rel)) offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("o router HTTP de topo só registra o Convex Auth e as rotas da allowlist", () => {
    const http = readFileSync(join(ROOT, "http.ts"), "utf8");
    expect(http).toContain("auth.addHttpRoutes(http)");
    const paths = [...http.matchAll(/http\.route\(\{\s*path:\s*"([^"]+)"/g)].map((m) => m[1]);
    expect(paths.sort()).toEqual([...HTTP_ROUTES].sort());
    expect(http.match(/http\.route\(/g)?.length ?? 0).toBe(HTTP_ROUTES.length);
  });
});
