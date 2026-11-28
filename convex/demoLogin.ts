// Cria (uma vez por ambiente) a conta de demonstração compartilhada que entra por senha.
// A membership de equipe na demo nasce no primeiro acesso (tenancy:joinDemo).
import { createAccount, retrieveAccount } from "@convex-dev/auth/server";
import { DEMO_LOGIN } from "../lib/demo-login";
import { internalAction } from "./_generated/server";

export const ensureAccount = internalAction({
  args: {},
  handler: async (ctx): Promise<"criada" | "já existia"> => {
    const account = { id: DEMO_LOGIN.email, secret: DEMO_LOGIN.password };
    try {
      await retrieveAccount(ctx, { provider: "password", account });
      return "já existia";
    } catch {
      // Sem conta (ou senha antiga): cria do zero.
    }
    await createAccount(ctx, {
      provider: "password",
      account,
      profile: { email: DEMO_LOGIN.email, name: "Demonstração" },
      shouldLinkViaEmail: false,
      shouldLinkViaPhone: false,
    });
    return "criada";
  },
});
