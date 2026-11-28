// Login: link mágico por e-mail (Resend) para contas reais + sessão anônima para a demo pública.
import { Anonymous } from "@convex-dev/auth/providers/Anonymous";
import { Email } from "@convex-dev/auth/providers/Email";
import { convexAuth } from "@convex-dev/auth/server";
import type { FunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import { safeRedirectPath } from "../lib/redirect";
import { internal } from "./_generated/api";
import { magicLinkHtml, magicLinkText } from "./lib/authEmail";

/** O link vale 20 minutos (o padrão do Auth.js é 24 h — longo demais para um link que dá acesso). */
const LINK_MAX_AGE_S = 20 * 60;

type RunMutation = (ref: FunctionReference<"mutation", "internal">, args: Record<string, unknown>) => Promise<unknown>;

const MagicLink = Email({
  id: "resend",
  name: "E-mail",
  maxAge: LINK_MAX_AGE_S,
  // Link mágico: basta o código do link (sem redigitar o e-mail no mesmo navegador).
  authorize: undefined,
  async sendVerificationRequest({ identifier, url }, ctx?: unknown) {
    const email = identifier.trim().toLowerCase();
    // Convex Auth não limita o ENVIO de e-mails (só tentativas de código erradas): o teto fica aqui.
    const runMutation = (ctx as { runMutation?: RunMutation } | undefined)?.runMutation;
    if (!runMutation) throw new Error("Contexto do Convex ausente no envio do link.");
    await runMutation(internal.authLimits.consumeEmail, { email });
    const key = process.env.AUTH_RESEND_KEY;
    if (!key) throw new ConvexError("O envio de e-mail ainda não está ligado neste ambiente. Use a demo por enquanto.");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.RESEND_FROM || "Boca a Boca <onboarding@resend.dev>",
        to: [email],
        subject: "Seu link de acesso ao Boca a Boca",
        html: magicLinkHtml(url, LINK_MAX_AGE_S / 60),
        text: magicLinkText(url, LINK_MAX_AGE_S / 60),
      }),
    });
    if (!res.ok) {
      console.error("auth.resend", res.status, (await res.text()).slice(0, 200));
      throw new ConvexError("Não deu para enviar o e-mail agora. Tente de novo em alguns minutos.");
    }
  },
});

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [MagicLink, Anonymous],
  callbacks: {
    // O link mágico volta para a página em que a pessoa estava (ex.: /plano). Só caminho relativo do
    // próprio site (SITE_URL): qualquer outra coisa vira "/" — sem open redirect.
    async redirect({ redirectTo }) {
      const site = (process.env.SITE_URL ?? "").replace(/\/+$/, "");
      if (!site) throw new ConvexError("Endereço do site não configurado.");
      return `${site}${safeRedirectPath(redirectTo)}`;
    },
  },
});
