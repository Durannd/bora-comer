"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { AuthOpening, AuthRecovery } from "@/components/app/auth-boot";
import { SignInScreen } from "@/components/app/sign-in-screen";
import { useAuthBoot } from "@/hooks/use-auth-boot";
import { safeRedirectPath } from "@/lib/redirect";

export default function EntrarPage() {
  const boot = useAuthBoot();
  const router = useRouter();

  useEffect(() => {
    // `/entrar?next=/plano`: depois do login volta para o link original (só caminho relativo do site).
    if (boot.isAuthenticated) router.replace(safeRedirectPath(new URLSearchParams(window.location.search).get("next") ?? "/"));
  }, [boot.isAuthenticated, router]);

  if (boot.needsRecovery) return <AuthRecovery websocketConnected={boot.connection.isWebSocketConnected} />;
  if (boot.isLoading || boot.holdForSession || boot.isAuthenticated) return <AuthOpening label="Entrando…" />;
  return <SignInScreen />;
}
