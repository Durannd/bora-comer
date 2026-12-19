"use client";

import { useAction } from "convex/react";
import { useEffect, useRef } from "react";
import { AuthOpening } from "@/components/app/auth-boot";
import { api } from "@/convex/_generated/api";
import { useAuthBoot } from "@/hooks/use-auth-boot";

/** Volta do Instagram: termina a conexão com a sessão de quem está neste navegador e segue para Ajustes. */
export default function ConectarInstagramPage() {
  const boot = useAuthBoot();
  const finish = useAction(api.oauth.finishInstagramOAuth);
  const started = useRef(false);
  const ready = boot.isAuthenticated || (!boot.isLoading && !boot.holdForSession);

  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    const go = (query: string) => window.location.replace(`/configuracoes?${query}#integracoes`);
    const ticket = window.location.hash.slice(1);
    window.history.replaceState(null, "", window.location.pathname);
    if (!boot.isAuthenticated) return go("erro=ig_sessao");
    finish({ ticket }).then(
      (r) => go(r.ok ? "conectado=instagram" : `erro=${r.error}`),
      () => go("erro=ig_exchange"),
    );
  }, [ready, boot.isAuthenticated, finish]);

  return <AuthOpening />;
}
