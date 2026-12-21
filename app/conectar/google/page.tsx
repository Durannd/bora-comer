"use client";

import { useAction } from "convex/react";
import { useEffect, useRef } from "react";
import { AuthOpening } from "@/components/app/auth-boot";
import { api } from "@/convex/_generated/api";
import { useAuthBoot } from "@/hooks/use-auth-boot";

/** Volta do Google: termina a conexão com a sessão de quem está neste navegador e segue para Avaliações. */
export default function ConectarGooglePage() {
  const boot = useAuthBoot();
  const terminar = useAction(api.googleAvaliacoes.terminar);
  const started = useRef(false);
  const ready = boot.isAuthenticated || (!boot.isLoading && !boot.holdForSession);

  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const go = (google: string) => window.location.replace(`/escuta?google=${google}`);
    const ticket = window.location.hash.slice(1);
    window.history.replaceState(null, "", window.location.pathname);
    if (!boot.isAuthenticated) return go("sessao");
    terminar({ ticket }).then(
      (r) => go(r.ok ? "ok" : r.erro),
      () => go("falhou"),
    );
  }, [ready, boot.isAuthenticated, terminar]);

  return <AuthOpening />;
}
