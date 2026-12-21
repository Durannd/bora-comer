"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useState } from "react";
import { useFalha } from "@/components/app/aviso-de-erro";
import { DEMO_LOGIN } from "@/lib/demo-login";

/**
 * Entrar na demo com um clique (QA W01): o mesmo login por senha da conta pública, sem a pessoa copiar
 * e-mail e senha. A membership de equipe na demo é criada logo depois, quando a sessão chega (AppShell).
 */
export function useDemoSignIn(fallback = "Não consegui abrir a demonstração agora. Tente de novo.") {
  const { signIn } = useAuthActions();
  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar } = useFalha();

  const enter = async (credentials: { email: string; password: string } = DEMO_LOGIN) => {
    setBusy(true);
    limpar();
    try {
      await signIn("password", { flow: "signIn", email: credentials.email.trim().toLowerCase(), password: credentials.password });
    } catch (e) {
      falhou(e, fallback);
      setBusy(false);
    }
  };

  return { enter, busy, falha };
}
