"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { Loader2, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { clearStoredConvexSession } from "@/lib/convex-auth-storage";
import { safeRedirectPath } from "@/lib/redirect";

export function AuthOpening({ label = "Abrindo o Ravi…" }: { label?: string }) {
  return (
    <div className="text-muted-foreground flex min-h-screen items-center justify-center gap-2 text-sm" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {label}
    </div>
  );
}

export function AuthRecovery({ websocketConnected }: { websocketConnected: boolean }) {
  const { signOut } = useAuthActions();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);

  const enterAgain = async () => {
    setLeaving(true);
    const signedOut = await Promise.race([
      signOut().then(
        () => true,
        () => false,
      ),
      new Promise<false>((resolve) => window.setTimeout(() => resolve(false), 1500)),
    ]);
    clearStoredConvexSession();
    const next = safeRedirectPath(`${window.location.pathname}${window.location.search}${window.location.hash}`);
    const target = `/entrar?next=${encodeURIComponent(next)}`;
    if (signedOut) router.replace(target);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- sem resposta do backend, só uma navegação inteira zera a sessão em memória
    else window.location.assign(target);
  };

  return (
    <main className="bg-background flex min-h-screen items-center justify-center px-4 py-10">
      <section className="bg-card w-full max-w-md rounded-2xl border p-6 text-base shadow-sm" role="alert">
        <div className="bg-ember/10 text-ember mb-4 grid size-11 place-items-center rounded-full" aria-hidden="true">
          <RefreshCw className="size-5" />
        </div>
        <h1 className="font-display mb-2 text-2xl tracking-tight">Não consegui abrir a sua conta</h1>
        <p className="text-muted-foreground mb-5 leading-relaxed">
          {websocketConnected
            ? "Seus posts e suas fotos continuam guardados. Toque em Tentar de novo. Se não abrir, entre de novo com o seu e-mail."
            : "A internet falhou na hora de abrir. Seus posts e suas fotos continuam guardados. Confira o Wi-Fi ou os dados do celular e toque em Tentar de novo."}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" className="min-h-12 flex-1 text-base" onClick={() => window.location.reload()}>
            <RefreshCw /> Tentar de novo
          </Button>
          <Button type="button" variant="outline" className="min-h-12 flex-1 text-base" disabled={leaving} onClick={() => void enterAgain()}>
            {leaving ? <Loader2 className="animate-spin" /> : null} Entrar de novo
          </Button>
        </div>
      </section>
    </main>
  );
}
