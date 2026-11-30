"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { normalizeLoginCode, parseLoginLink, stripLoginParams } from "@/convex/lib/authCode";

/**
 * Troca do link de acesso (`?code=&email=`) pela sessão. O ConvexAuthProvider roda com
 * shouldHandleCode={false}: a troca é feita aqui com o e-mail do link, então funciona em qualquer
 * navegador/aparelho. Se falhar (código vencido, já usado ou substituído por um e-mail mais novo), a
 * tela de entrada mostra o motivo em vez da página inicial.
 */
export type LinkLoginState =
  | { status: "idle" }
  | { status: "exchanging"; email: string | null }
  | { status: "failed"; email: string | null };

const LinkLoginContext = createContext<{ state: LinkLoginState; dismiss: () => void }>({
  state: { status: "idle" },
  dismiss: () => {},
});

/** Evita trocar o mesmo código duas vezes (Strict Mode/remontagem contariam tentativa errada). */
let handledCode: string | null = null;

export function LinkLoginProvider({ children }: { children: ReactNode }) {
  const { signIn } = useAuthActions();
  const [state, setState] = useState<LinkLoginState>({ status: "idle" });

  useEffect(() => {
    const link = parseLoginLink(window.location.search);
    if (!link || handledCode === link.code) return;
    handledCode = link.code;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- estado vem da URL, lida só no navegador
    setState({ status: "exchanging", email: link.email });
    void (async () => {
      let ok = false;
      try {
        // Link novo traz o e-mail (código curto); link antigo (só ?code=, 32 caracteres) vai sem.
        const res = link.email
          ? await signIn("resend", { email: link.email, code: normalizeLoginCode(link.code) })
          : await signIn(undefined as unknown as string, { code: link.code });
        ok = res.signingIn;
      } catch {
        ok = false;
      }
      window.history.replaceState(window.history.state, "", stripLoginParams(window.location.href));
      setState(ok ? { status: "idle" } : { status: "failed", email: link.email });
    })();
  }, [signIn]);

  return (
    <LinkLoginContext.Provider value={{ state, dismiss: () => setState({ status: "idle" }) }}>{children}</LinkLoginContext.Provider>
  );
}

export function useLinkLogin() {
  return useContext(LinkLoginContext);
}
