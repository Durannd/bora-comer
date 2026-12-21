// Login: link mágico por e-mail (Resend) para contas reais + senha SÓ para a conta de demonstração
// compartilhada (credenciais públicas em lib/demo-login.ts). Cadastro por senha não existe.
import { corta } from "./lib/text";
import { Email } from "@convex-dev/auth/providers/Email";
import { Password } from "@convex-dev/auth/providers/Password";
import { convexAuth } from "@convex-dev/auth/server";
import type { FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { isDemoEmail, isDemoPassword, isRevisaoEmail } from "../lib/demo-login";
import { safeRedirectPath } from "../lib/redirect";
import { internal } from "./_generated/api";
import type { MutationCtx } from "./_generated/server";
import { acceptInvitesFor } from "./team";
import { magicLinkHtml, magicLinkText } from "./lib/authEmail";
import { formatLoginCode, generateLoginCode, loginLinkWithEmail } from "./lib/authCode";

/** O link vale 20 minutos (o padrão do Auth.js é 24 h — longo demais para um link que dá acesso). */
const LINK_MAX_AGE_S = 20 * 60;

type RunMutation = (ref: FunctionReference<"mutation", "internal">, args: Record<string, unknown>) => Promise<unknown>;

const MagicLink = Email({
  id: "resend",
  name: "E-mail",
  maxAge: LINK_MAX_AGE_S,
  // Código curto (8 caracteres) que vai no link E para digitar. É sempre trocado junto com o e-mail
  // (signIn("resend", { email, code }), ver lib/authCode): o link funciona em qualquer navegador e o
  // limite de tentativas erradas por e-mail do Convex Auth vale. Sem e-mail, o próprio Convex Auth
  // recusa código curto (só links antigos de 32 caracteres passam sem e-mail).
  generateVerificationToken: async () => generateLoginCode(),
  authorize: undefined,
  async sendVerificationRequest({ identifier, url: rawUrl, token }, ctx?: unknown) {
    const email = identifier.trim().toLowerCase();
    const url = loginLinkWithEmail(rawUrl, email);
    const code = formatLoginCode(token);
    // A conta de demonstração entra só pela senha pública (o link iria para uma caixa de ninguém).
    if (isDemoEmail(email)) throw new ConvexError("Esta é a conta de demonstração: entre com a senha mostrada na tela.");
    if (isRevisaoEmail(email)) throw new ConvexError("Esta conta entra com e-mail e senha.");
    // Convex Auth não limita o ENVIO de e-mails (só tentativas de código erradas): o teto fica aqui.
    const runMutation = (ctx as { runMutation?: RunMutation } | undefined)?.runMutation;
    if (!runMutation) throw new Error("Contexto do Convex ausente no envio do link.");
    await runMutation(internal.authLimits.consumeEmail, { email });
    const key = process.env.AUTH_RESEND_KEY;
    // Modo de teste do cadastro (QA N01): SÓ no deployment de desenvolvimento, com AUTH_DEV_MAGIC_LINK_LOG=1
    // (nunca definida em produção), o link vai para o log do Convex. Sem chave da Resend, fica só no log.
    if (process.env.AUTH_DEV_MAGIC_LINK_LOG === "1") {
      console.log(`[DEV] link mágico para ${email}: ${url} (código: ${code})`);
      if (!key) return;
    }
    if (!key) throw new ConvexError("O envio de e-mail ainda não está ligado neste ambiente. Use a demo por enquanto.");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.RESEND_FROM || "Ravi <onboarding@resend.dev>",
        to: [email],
        subject: `Seu acesso ao Ravi (código ${code})`,
        html: magicLinkHtml(url, LINK_MAX_AGE_S / 60, code),
        text: magicLinkText(url, LINK_MAX_AGE_S / 60, code),
      }),
    });
    if (!res.ok) {
      console.error("auth.resend", res.status, corta(await res.text(), 200));
      throw new ConvexError("Não deu para enviar o e-mail agora. Tente de novo em alguns minutos.");
    }
  },
});

const DemoPassword = Password({
  id: "password",
  // Só "signIn" da conta de demonstração. signUp/reset ficam fechados: a conta é criada por
  // demoLogin:ensureAccount (internal), nunca pelo navegador.
  profile(params) {
    const email = String(params.email ?? "").trim().toLowerCase();
    if (params.flow !== "signIn") throw new ConvexError("E-mail ou senha inválidos.");
    // Conta de quem analisa o app na Meta (convex/revisao.ts): a senha guardada decide, e os erros contam
    // para a trava do Convex Auth (a senha não é pública).
    if (isRevisaoEmail(email)) return { email };
    if (!isDemoEmail(email)) throw new ConvexError("E-mail ou senha inválidos.");
    // A conta é compartilhada e o Convex Auth conta os erros por CONTA: senha errada para aqui, antes do
    // contador, para ninguém trancar a demo dos outros. A senha já é pública, então nada vaza.
    if (!isDemoPassword(params.password)) throw new ConvexError("E-mail ou senha inválidos.");
    return { email };
  },
});

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [MagicLink, DemoPassword],
  callbacks: {
    // Convite da tela Equipe: quem entra com o e-mail convidado já vira membro, na mesma transação do login.
    async afterUserCreatedOrUpdated(ctx, { userId }) {
      await acceptInvitesFor(ctx as unknown as Pick<MutationCtx, "db">, userId);
    },
    // O link mágico volta para a página em que a pessoa estava (ex.: /plano). Só caminho relativo do
    // próprio site (SITE_URL): qualquer outra coisa vira "/" — sem open redirect.
    async redirect({ redirectTo }) {
      const site = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
      if (!site) throw new ConvexError("Endereço do site não configurado.");
      return `${site}${safeRedirectPath(redirectTo)}`;
    },
  },
});
