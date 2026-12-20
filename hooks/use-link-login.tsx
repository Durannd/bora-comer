"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth } from "convex/react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { normalizeLoginCode, parseLoginLink, stripLoginParams } from "@/convex/lib/authCode";
import { entenderErro } from "@/lib/errors";

/**
 * Troca do link de acesso (`?code=&email=`) pela sessão. O ConvexAuthProvider roda com
 * shouldHandleCode={false}: a troca é feita aqui com o e-mail do link, então funciona em qualquer
 * navegador/aparelho. Se falhar (código vencido, já usado ou substituído por um e-mail mais novo), a
 * tela de entrada mostra o motivo em vez da página inicial.
 */
export type LinkLoginState =
  | { status: "idle" }
  | { status: "exchanging"; email: string | null }
  | { status: "failed"; email: string | null; semInternet: boolean };

const LinkLoginContext = createContext<{ state: LinkLoginState }>({ state: { status: "idle" } });

/** Evita trocar o mesmo código duas vezes (Strict Mode/remontagem contariam tentativa errada). */
let handledCode: string | null = null;

export function LinkLoginProvider({ children }: { children: ReactNode }) {
  const { signIn } = useAuthActions();
  const [state, setState] = useState<LinkLoginState>({ status: "idle" });
  const { isAuthenticated } = useConvexAuth();

  // Entrou (pelo código digitado ou de outro jeito): o aviso de link que falhou não volta ao sair.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reação à sessão, não há outro gatilho
    if (isAuthenticated) setState((s) => (s.status === "failed" ? { status: "idle" } : s));
  }, [isAuthenticated]);

  useEffect(() => {
    const link = parseLoginLink(window.location.search);
    if (!link || handledCode === link.code) return;
    handledCode = link.code;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- estado vem da URL, lida só no navegador
    setState({ status: "exchanging", email: link.email });
    void (async () => {
      let ok = false;
      let semInternet = false;
      try {
        // Link novo traz o e-mail (código curto); link antigo (só ?code=, 32 caracteres) vai sem.
        const res = link.email
          ? await signIn("resend", { email: link.email, code: normalizeLoginCode(link.code) })
          : await signIn(undefined as unknown as string, { code: link.code });
        ok = res.signingIn;
      } catch (e) {
        semInternet = entenderErro(e).tipo === "internet";
      }
      // Caiu a internet: o link continua valendo, então ele fica no endereço para abrir de novo.
      if (!semInternet) window.history.replaceState(window.history.state, "", stripLoginParams(window.location.href));
      setState(ok ? { status: "idle" } : { status: "failed", email: link.email, semInternet });
    })();
  }, [signIn]);

  return (
    <LinkLoginContext.Provider value={{ state }}>{children}</LinkLoginContext.Provider>
  );
}

export function useLinkLogin() {
  return useContext(LinkLoginContext);
}
