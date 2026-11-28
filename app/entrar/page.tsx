"use client";

import { useConvexAuth } from "convex/react";
import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { SignInScreen } from "@/components/app/sign-in-screen";
import { safeRedirectPath } from "@/lib/redirect";

export default function EntrarPage() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const router = useRouter();

  useEffect(() => {
    // `/entrar?next=/plano`: depois do login volta para o link original (só caminho relativo do site).
    if (isAuthenticated) router.replace(safeRedirectPath(new URLSearchParams(window.location.search).get("next") ?? "/"));
  }, [isAuthenticated, router]);

  if (isLoading || isAuthenticated) {
    return (
      <div className="text-muted-foreground flex min-h-screen items-center justify-center gap-2 text-sm">
        <Loader2 className="size-4 animate-spin" /> Entrando…
      </div>
    );
  }
  return <SignInScreen />;
}
