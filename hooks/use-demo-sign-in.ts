"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useState } from "react";
import { DEMO_LOGIN } from "@/lib/demo-login";

/**
 * Entrar na demo com um clique (QA W01): o mesmo login por senha da conta pública, sem a pessoa copiar
 * e-mail e senha. A membership de equipe na demo é criada logo depois, quando a sessão chega (AppShell).
 */
export function useDemoSignIn() {
  const { signIn } = useAuthActions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enter = async (credentials: { email: string; password: string } = DEMO_LOGIN) => {
    setBusy(true);
    setError(null);
    try {
      await signIn("password", { flow: "signIn", email: credentials.email.trim().toLowerCase(), password: credentials.password });
    } catch {
      setError("Não deu para abrir a demo agora. Tente de novo em instantes.");
      setBusy(false);
    }
  };

  return { enter, busy, error };
}
