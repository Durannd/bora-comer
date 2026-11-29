"use client";

import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { hasLauncher } from "@/lib/nav";
import { cn } from "@/lib/utils";

/**
 * Botão flutuante para abrir o copiloto de qualquer tela. Para não cobrir botões no meio da página:
 * no topo é a pílula "Perguntar ao Boca"; depois de rolar vira só o ícone (e some enquanto a pessoa rola
 * para baixo). O fim da página tem espaço reservado no AppShell. Não aparece no copiloto nem no plano.
 */
export function CopilotLauncher() {
  const pathname = usePathname();
  const [hidden, setHidden] = useState(false);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    let lastY = window.scrollY;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      const y = window.scrollY;
      setCompact(y > 80);
      // Rolando para baixo (fora do topo): esconde; para cima: mostra. Parado por 1,2 s: volta (como ícone).
      if (Math.abs(y - lastY) > 6) setHidden(y > lastY && y > 80);
      lastY = y;
      clearTimeout(idle);
      idle = setTimeout(() => setHidden(false), 1200);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      clearTimeout(idle);
    };
  }, []);

  if (!hasLauncher(pathname)) return null;
  return (
    <Link
      href="/copiloto"
      aria-label="Perguntar ao Boca"
      title="Perguntar ao Boca (copiloto)"
      className={cn(
        "bg-ember focus-visible:ring-ring/50 fixed right-4 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 flex size-12 items-center justify-center gap-2 rounded-full text-sm font-medium text-white shadow-lg transition-all duration-300 hover:scale-105 focus-visible:translate-y-0 focus-visible:opacity-100 focus-visible:ring-3 focus-visible:outline-none motion-reduce:transition-none md:right-6 md:bottom-6",
        !compact && "sm:size-auto sm:px-4 sm:py-3",
        hidden && "pointer-events-none translate-y-24 opacity-0",
      )}
    >
      <MessageCircle className="size-5" aria-hidden="true" />
      <span className={cn("hidden", !compact && "sm:inline")}>Perguntar ao Boca</span>
    </Link>
  );
}
