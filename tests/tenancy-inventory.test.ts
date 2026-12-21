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
  "businesses.publicPage", // página pública /n/<slug>: só página ativada, lista fechada de campos públicos (lib/publicPage)
  "businesses.publicPages", // sitemap e llms.txt: slug, nome e se é a demo das páginas ativas
  "seed.resetDemo", // ops: ADMIN_TOKEN obrigatório (falha fechada)
  "preview.get", // link de prévia do WhatsApp: o token aleatório (48 h) é a permissão, só daquele post
  "preview.uploadUrl", // idem + teto de envios por link + orçamento do dia
  "preview.saveVideo", // idem: só grava o vídeo do Reel daquele post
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
  "telegramHttp.telegramWebhookHttp", // POST /telegram/webhook: só com X-Telegram-Bot-Api-Secret-Token certo
  // Ravi Close: as rotas públicas da loja passam pelo proxy server-side do Next e usam o mesmo LINKS_SECRET.
  "closeHttp.storeHttp", // GET /close/store: vitrine pública já minimizada, sem ids internos nem dados do dono
  "closeHttp.orderHttp", // GET /close/order: recibo/checkout pelo código aleatório do pedido
  "closeHttp.checkoutHttp", // POST /close/checkout: cria pedido público com rate limit e preço só do servidor
  "closeHttp.verifyHttp", // POST /close/verify: verificação onchain; nunca confia em declaração do comprador
  "closeHttp.buyerMessageHttp", // POST /close/message: agente comprador com rate limit e sessão aleatória
  "closeHttp.buyerConversationHttp", // GET /close/conversation: só a conversa da capability da sessão
  "closeHttp.walletLinkHttp", // POST /close/wallet-link: consome código de uso único; nunca lê chave privada
  "closeHttp.walletLinkPreviewHttp", // GET /close/wallet-link: nome público do negócio + validade daquele código
  // Callback do OAuth do Instagram: em vez de segredo compartilhado, a guarda é o state opaco persistido,
  // expirável e de uso único — consumido antes de qualquer troca de código ou escrita (ver guarda abaixo).
  "oauth.instagramCallbackHttp", // GET /oauth/instagram/callback: redireciona sem token/erro do provedor na URL
  "googleAvaliacoes.googleCallbackHttp", // GET /oauth/google/callback: mesma guarda do Instagram (state de uso único)
]);
// Rotas do router de topo (o webhook do WhatsApp tem GET e POST no mesmo caminho).
const HTTP_ROUTES = [
  "/clicks/record",
  "/clicks/preview",
  "/close/store",
  "/close/order",
  "/close/checkout",
  "/close/verify",
  "/close/message",
  "/close/conversation",
  "/close/wallet-link",
  "/close/wallet-link",
  "/whatsapp/webhook",
  "/whatsapp/webhook",
  "/telegram/webhook",
  "/oauth/instagram/callback",
  "/oauth/google/callback",
];
/** Guarda obrigatória no começo das HTTP actions que não usam o LINKS_SECRET. */
const WEBHOOK_GUARDS: Record<string, string> = {
  "whatsappHttp.whatsappVerifyHttp": "verifyHandshake(",
  "whatsappHttp.whatsappWebhookHttp": "if (!(await verifySignature(raw",
  "telegramHttp.telegramWebhookHttp": "if (!verifySecretToken(",
  // Sem state na query o callback sai antes de tocar no banco; o consumo atômico do state é o vínculo.
  "oauth.instagramCallbackHttp": 'if (!/^[0-9a-f]{64}$/.test(state)) return oauthFailure("ig_state");',
  "googleAvaliacoes.googleCallbackHttp": 'if (!/^[0-9a-f]{64}$/.test(state)) return voltar("nao_reconhecido");',
};

import { ROLE_CAPABILITIES, type Capability } from "../convex/lib/permissions";

/** read = qualquer membro (sem `perm`); uma capacidade = a função declara `perm: "<capacidade>"`. */
type Access = "read" | Capability | "authed" | "raw" | "http";

/**
 * Classificação de todas as funções públicas. read/write = qualquer membro (convidado da demo incluso;
 * as caras consomem o orçamento do negócio); staff = dono + equipe; owner = só o dono;
 * authed = só login (sem negócio); raw = allowlist acima.
 */
const CLASSIFICATION: Record<string, Access> = {
  "businesses.bySlug": "raw",
  "businesses.update": "negocio_editar",
  "brand.get": "read",
  "brand.save": "negocio_editar",
  "brand.setLogo": "negocio_editar",
  "brand.removeLogo": "negocio_editar",
  "brand.removeTheme": "negocio_editar",
  "brand.suggestFromInstagram": "negocio_editar", // Gemini visão (custo): só quem edita o perfil
  "brand.generateTheme": "negocio_editar",
  "brand.reset": "negocio_editar", // S-25 voltar ao padrão (na demo recusa: identidade só prévia)
  "brand.suggestFromSite": "negocio_editar", // busca o site (Node, só endereço público) + visão (custo)
  "brand.suggestFromMaterial": "negocio_editar", // foto/PDF recém-enviado + visão (custo); o arquivo é apagado
  "brand.decide": "negocio_editar", // aviso da sugestão: usar nos posts ou "não gostei" (volta ao padrão)
  "businesses.publicPage": "raw",
  "businesses.publicPages": "raw",
  "businesses.publicPageStatus": "read",
  "businesses.setPublicPage": "conteudo_criar", // handler exige negocio_editar fora da demo (a demo não tem dono)
  // Ravi Close: leitura do catálogo/vendas é do tenant; escrita usa a capacidade operacional catalogo_editar.
  "catalog.list": "read",
  "catalog.events": "read",
  "catalog.upsert": "catalogo_editar", // handler bloqueia convidado legado fora da demo
  "catalog.setActive": "catalogo_editar", // idem
  "businesses.publishFaq": "conteudo_criar", // handler exige conteudo_publicar fora da demo
  // Personagem da marca (aba Personagem do Estúdio): selfie e amostra de voz consomem o orçamento.
  "characters.list": "read",
  "characters.generateUploadUrl": "conteudo_criar",
  "characters.save": "conteudo_criar",
  "characters.setActive": "conteudo_criar",
  "characters.remove": "conteudo_criar",
  "characters.analyzeSelfie": "conteudo_criar",
  "portraitsNode.generate": "conteudo_criar",
  // I2: imagem com IA (melhorar foto real e arte de fundo): orçamento + teto do dia; quota é só leitura.
  "storiesAvulsos.list": "read", // só os stories que quem pede pode ver (visibleToViewer)
  "storiesAvulsos.one": "read",
  "storiesAvulsos.ask": "conteudo_criar",
  "storiesAvulsos.change": "conteudo_criar", // já aprovado: o handler exige conteudo_publicar
  "storiesAvulsos.approve": "conteudo_publicar",
  "storiesAvulsos.cancel": "conteudo_publicar",
  "imageAi.enhance": "conteudo_criar",
  "imageAi.generateArt": "conteudo_criar",
  "imageAi.quota": "read",
  "portraitsNode.generateKit": "conteudo_criar",
  "tts.sample": "conteudo_criar",
  "knowledge.list": "read",
  "knowledge.add": "conhecimento_editar",
  "knowledge.remove": "conhecimento_editar",
  "knowledge.saveOperationalFacts": "conhecimento_editar",
  "onboarding.googleLookup": "coleta_rodar",
  "onboarding.saveDetails": "negocio_editar",
  // O2: onboarding conversado. Sem negócio ainda: só login + teto diário da pessoa; com businessId, o handler
  // confere negocio_editar (internal.tenancy.check) e cobra do negócio.
  "onboarding.transcribeTalk": "authed",
  "onboarding.interpret": "authed",
  "onboarding.profileOf": "read",
  "onboarding.saveProfile": "negocio_editar",
  // Plano do negócio: só o dono; as duas funcionam sem plano ativo (senão ninguém sairia do bloqueio).
  "acesso.resgatar": "plano_gerir",
  "acesso.instagramConectado": "integracoes_gerir",
  "acesso.usoDoMes": "read",
  "actions.list": "read",
  "firstPost.createFromPhoto": "conteudo_criar",
  "firstPost.createFromMedia": "conteudo_criar",
  "firstPost.requestChange": "conteudo_criar",
  "firstPost.saveTexts": "conteudo_criar",
  "firstPost.checkText": "conteudo_publicar",
  "actions.toggle": "acoes_gerir",
  "actions.toggleStep": "acoes_gerir",
  "actions.delegate": "acoes_gerir",
  "close.settings": "read",
  "close.saveWallet": "integracoes_gerir", // carteira é configuração sensível/cofre: só dono
  "close.saveWalletSigned": "integracoes_gerir", // assinatura da carteira no navegador autenticado: mesma trava do endereço manual
  "close.disconnectWallet": "integracoes_gerir",
  "close.createWalletLink": "integracoes_gerir",
  "close.setStoreActive": "integracoes_gerir",
  "close.saveStoreMode": "catalogo_editar",
  "close.saveStoreTheme": "catalogo_editar",
  "close.createStorePreviewLink": "catalogo_editar",
  "close.createCheckout": "catalogo_editar",
  "close.verifyNow": "catalogo_editar",
  "close.orders": "read",
  "close.stats": "read",
  "competitors.list": "read",
  "maya.startCycle": "agentes_rodar",
  "maya.runAgent": "agentes_rodar",
  "maya.startNurture": "agentes_rodar", // série de nutrição no plano (sem LLM, 1 unidade do orçamento)
  "theo.counterAttack": "conteudo_criar", // contra-ataque: roteiro da Nina (orçamento da Nina)
  "vera.answerContent": "conteudo_criar", // conteúdo-resposta + FAQ em rascunho (orçamento da Nina)
  "nina.createPost": "conteudo_criar",
  "nina.reelExtras": "read",
  // M2: músicas do Instagram no Reel (Audio API).
  "music.status": "read", // só o booleano "Página conectada"
  "music.buscar": "conteudo_criar",
  "music.choose": "conteudo_criar",
  "music.usarDaBusca": "conteudo_criar",
  "music.suggestAgain": "conteudo_criar",
  "music.refreshPreviews": "conteudo_criar",
  "nina.formatAdvice": "conteudo_criar", // S1: dica de formato no Estúdio (só leitura do dossiê)
  "media.generateUploadUrl": "authed",
  "media.create": "midia_enviar",
  "media.list": "read",
  "media.count": "read",
  "media.remove": "midia_apagar",
  "media.reanalyze": "midia_enviar",
  "media.correct": "midia_enviar", // correção do dono (prato, tags, cenas): a Nina usa nas próximas análises
  "media.setExcluded": "midia_enviar", // "não usar": fica na galeria, sai dos posts
  "signals.list": "read",
  "signals.stats": "read",
  "signals.approveReply": "avaliacoes_responder",
  "avaliacoes.fontes": "read",
  "avaliacoes.conectarGoogle": "integracoes_gerir",
  "avaliacoes.desligarGoogle": "integracoes_gerir",
  "avaliacoes.responder": "avaliacoes_responder", // publica no Instagram do próprio negócio
  "copilot.threads": "read",
  "copilot.messages": "read",
  "copilot.send": "copiloto_usar",
  "copilot.activeThread": "read",
  "copilot.prefs": "read",
  // Autonomia e avisos do próprio usuário; tipos de post/resposta conferem a capacidade dentro.
  "copilot.setAutonomy": "copiloto_usar",
  "copilot.setNotices": "copiloto_usar",
  "copilot.setNoticeChannel": "copiloto_usar", // só um canal que a pessoa tem (conferido no handler)
  "copilot.confirmAction": "authed",
  "copilot.chooseApproval": "authed", // P1: mesma checagem do confirmAction (conversa do usuário + papel)
  "ingest/store.reputation": "read",
  "ingest/store.recentRuns": "read",
  "ingest/store.latestSeo": "read",
  "trends.list": "read",
  "trends.research": "read", // R1: quando a pesquisa dos 30 dias rodou + sugestões de busca do Google (dado público)
  "trends.dismiss": "conteudo_criar",
  "trends.restore": "conteudo_criar",
  "seed.resetDemo": "raw",
  "ingest/sync.runAll": "coleta_rodar",
  "ingest/sync.runProvider": "coleta_rodar",
  "insights.list": "read",
  "impact.workSaved": "read",
  "instagram.latest": "read",
  "instagram.setAutoPublish": "conteudo_publicar",
  "stories.setEnabled": "conteudo_publicar",
  "stories.dismiss": "conteudo_publicar",
  "instagram.syncNow": "coleta_rodar",
  "parcerias.list": "read",
  "parcerias.dismiss": "conteudo_criar",
  "parcerias.restore": "conteudo_criar",
  "parcerias.discover": "agentes_rodar",
  "parcerias.writeBrief": "conteudo_criar",
  "runs.recent": "read",
  "reports.list": "read",
  "reports.delivery": "read",
  "reports.sendNow": "negocio_editar",
  "posts.list": "read",
  "posts.updateDraft": "conteudo_criar",
  "posts.saveSlides": "conteudo_criar",
  "posts.setLook": "conteudo_criar",
  "posts.approve": "conteudo_publicar",
  "posts.approveWith": "conteudo_publicar",
  "posts.approvalOptions": "conteudo_publicar",
  "posts.reject": "conteudo_publicar",
  "posts.apagar": "conteudo_publicar",
  "posts.desfazerApagar": "conteudo_publicar",
  "posts.unschedule": "conteudo_publicar",
  "posts.publishNow": "conteudo_publicar",
  "posts.resolvePromiseBlock": "conteudo_publicar",
  "posts.setSlideImages": "conteudo_publicar",
  "posts.setVideoRender": "conteudo_criar",
  "posts.mediaDownloads": "dados_ver",
  "posts.learningsFor": "read",
  "integrations.status": "read",
  "integrations.saveCredential": "integracoes_gerir",
  "integrations.connections": "read",
  "integrations.disconnect": "integracoes_gerir",
  // OAuth do Instagram: iniciar é cofre (só dono); o callback público se liga pelo state de uso único.
  "googleAvaliacoes.iniciar": "integracoes_gerir",
  "googleAvaliacoes.googleCallbackHttp": "http",
  "googleAvaliacoes.terminar": "authed", // bilhete de uso único preso a quem iniciou; confere integracoes_gerir no negócio
  "googleAvaliacoes.escolherLocal": "integracoes_gerir",
  "googleAvaliacoes.autorizarSozinho": "integracoes_gerir",
  "googleAvaliacoes.sair": "integracoes_gerir",
  "oauth.startInstagramOAuth": "integracoes_gerir",
  "oauth.instagramCallbackHttp": "http",
  "oauth.finishInstagramOAuth": "authed", // bilhete de uso único preso a quem iniciou; confere integracoes_gerir no negócio
  "vera.latest": "read",
  "vera.start": "agentes_rodar",
  "vera.addToPlan": "acoes_gerir",
  "tenancy.me": "raw",
  "tenancy.myBusinesses": "raw",
  "tenancy.joinDemo": "raw",
  "tenancy.createBusiness": "raw",
  // Ordens de serviço (agente A): o convidado da demo opera a OS (a demo não tem dono); "verificada" é
  // conferida no handler (canTransition: dono, ou convidado só na demo); reevaluateNow só roda na demo.
  "workOrders.list": "read",
  "workOrders.get": "read",
  "workOrders.createFromAction": "acoes_gerir",
  "workOrders.setStatus": "acoes_gerir",
  "workOrders.toggleStep": "acoes_gerir",
  "workOrders.reevaluateNow": "agentes_rodar",
  "links.ensureForPost": "conteudo_criar",
  "links.createForAction": "acoes_gerir",
  "links.ensureBio": "conteudo_criar", // handler exige dono fora da demo (a demo não tem dono)
  "links.ensureStore": "conteudo_criar", // handler exige dono fora da demo; o destino é a vitrine, não o WhatsApp
  "links.setActive": "integracoes_gerir",
  "links.list": "read",
  "links.stats": "read",
  "signals.approveBatch": "avaliacoes_responder",
  "signals.undoBatch": "avaliacoes_responder", // handler: só o autor do lote ou o dono, em até 10 min
  "signals.sla": "read",
  "alerts.open": "read",
  "alerts.dismiss": "avaliacoes_responder",
  "alerts.getSettings": "integracoes_gerir",
  "alerts.saveSettings": "integracoes_gerir",
  "alerts.simulateNegative": "avaliacoes_responder", // handler exige o tenant demo (isDemo) + 1 a cada 3 min
  // Diário do dia (copiloto): qualquer membro anota; o convidado da demo só vê/apaga as próprias anotações
  // (filtro no handler). O áudio custa 1 unidade e é apagado logo depois da transcrição.
  "direcao.opcoes": "read",
  "direcao.trocar": "conteudo_criar",
  "direcao.pedir": "conteudo_criar",
  "diary.today": "read",
  "diary.add": "diario_escrever",
  "diary.remove": "diario_escrever",
  "diary.generateAudioUploadUrl": "copiloto_usar",
  "diary.transcribe": "copiloto_usar",
  "team.list": "read", // e-mails e telefones dos outros só para o dono
  "team.invite": "membros_gerir",
  "team.cancelInvite": "membros_gerir",
  "team.setRole": "membros_gerir",
  "team.remove": "membros_gerir",
  "team.setPhone": "read", // handler: o próprio WhatsApp, ou o dono edita o de qualquer um
  "preview.get": "raw",
  "preview.uploadUrl": "raw",
  "preview.saveVideo": "raw",
  "linksHttp.recordClickHttp": "http",
  "linksHttp.previewHttp": "http",
  "whatsappHttp.whatsappVerifyHttp": "http",
  "whatsappHttp.whatsappWebhookHttp": "http",
  "telegramHttp.telegramWebhookHttp": "http",
  "closeHttp.storeHttp": "http",
  "closeHttp.orderHttp": "http",
  "closeHttp.checkoutHttp": "http",
  "closeHttp.verifyHttp": "http",
  "closeHttp.buyerMessageHttp": "http",
  "closeHttp.buyerConversationHttp": "http",
  "closeHttp.walletLinkHttp": "http",
  "closeHttp.walletLinkPreviewHttp": "http",
  // Telegram do próprio usuário (Ajustes): qualquer membro conecta/desconecta a própria conta.
  "telegram.linkStatus": "read",
  "telegram.createLinkCode": "copiloto_usar",
  "telegram.reuseTelegram": "copiloto_usar",
  "telegram.unlink": "copiloto_usar",
};

const TENANT_WRAPPERS = ["tenantQuery", "tenantMutation", "tenantAction", "docQuery", "docMutation", "docAction"];
const AUTHED_WRAPPERS = ["authedQuery", "authedMutation", "authedAction"];
// Wrapper local derivado de docMutation (posts.ts): `const postMutation = docMutation("posts", "postId")`.
const LOCAL_ALIASES: Record<string, string> = { postMutation: "docMutation", postQuery: "docQuery" };

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === "_generated" || name === "lib" ? [] : files(full);
    return name.endsWith(".ts") ? [full] : [];
  });
}

type Found = { key: string; wrapper: string; roles: string | null; perm: string | null };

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
      const perm = /perm:\s*"(\w+)"/.exec(body)?.[1] ?? null;
      out.push({ key: `${mod}.${name}`, wrapper, roles, perm });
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

  it("callback OAuth não conecta nada sozinho; quem termina é a sessão de quem iniciou", () => {
    const src = readFileSync(join(ROOT, "oauth.ts"), "utf8");
    const trecho = (from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to));
    const callback = trecho("export const instagramCallbackHttp = httpAction(", "export const finishInstagramOAuth");
    expect(callback).not.toMatch(/exchange\w*Code\(|storeExchangedToken\(/);
    // O texto do erro do provedor nunca volta na URL de redirect; só códigos curtos e fixos.
    expect(callback).not.toContain("error_description");
    const finish = trecho("export const finishInstagramOAuth", "// ---------- Renovação");
    const ordem = ["takeInstagramTicket", "internal.tenancy.check", "exchangeInstagramCode(", "storeExchangedToken("].map((x) => finish.indexOf(x));
    expect(ordem[0]).toBeGreaterThan(-1);
    expect([...ordem].sort((x, y) => x - y)).toEqual(ordem);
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
              : access === "read"
                ? tenant && f.perm === null && (f.roles === null || f.roles === "ANY_ROLE")
                : tenant && f.roles === null && f.perm === access;
      if (!ok) mismatches.push(`${f.key}: ${f.wrapper} roles=${f.roles} esperado=${access}`);
    }
    expect(mismatches).toEqual([]);
  });

  it("toda capacidade usada existe no contrato de permissões", () => {
    const known = new Set(Object.values(ROLE_CAPABILITIES).flatMap((set) => [...set]));
    const unknown = found.filter((f) => f.perm && !known.has(f.perm as Capability)).map((f) => `${f.key}: ${f.perm}`);
    expect(unknown).toEqual([]);
  });

  it("só o plano e o desconectar funcionam sem plano ativo", () => {
    const livres = files(ROOT).flatMap((file) => {
      const src = readFileSync(file, "utf8");
      return [...src.matchAll(/semPlano: true/g)].map((m) => [...src.slice(0, m.index).matchAll(/export const (\w+) = /g)].at(-1)![1]);
    });
    expect(livres.sort()).toEqual(["disconnect", "instagramConectado", "resgatar", "sair"]);
  });

  it("authedAction com businessId opcional confere o papel antes de tudo (onboarding conversado)", () => {
    const src = readFileSync(join(ROOT, "onboarding.ts"), "utf8");
    for (const name of ["transcribeTalk", "interpret"]) {
      const body = src.slice(src.indexOf(`export const ${name} = authedAction(`));
      const at = body.indexOf("handler");
      expect(body.slice(at, at + 300)).toContain("await guardTalk(ctx,");
    }
    expect(src).toContain('internal.tenancy.check, { businessId, perm: "negocio_editar" }');
  });

  it("só os módulos da allowlist importam os builders crus do Convex", () => {
    const allowed = new Set(["tenancy.ts", "businesses.ts", "seed.ts", "preview.ts", "lib/tenancy.ts"]);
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
