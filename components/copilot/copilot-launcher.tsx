"use client";

import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** Botão flutuante para abrir o copiloto de qualquer tela. Some ao rolar para baixo (não cobre o conteúdo). */
export function CopilotLauncher() {
  const pathname = usePathname();
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let lastY = window.scrollY;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      const y = window.scrollY;
      // Rolando para baixo (fora do topo): esconde; para cima: mostra. Parado por 1,2 s: volta.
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

  if (pathname.startsWith("/copiloto")) return null;
  return (
    <Link
      href="/copiloto"
      aria-label="Abrir o copiloto"
      className={cn(
        "bg-ember fixed right-4 bottom-20 z-30 flex items-center gap-2 rounded-full px-4 py-3 text-sm font-medium text-white shadow-lg transition-all duration-300 hover:scale-105 focus-visible:translate-y-0 focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none motion-reduce:transition-none md:right-6 md:bottom-6",
        hidden && "pointer-events-none translate-y-24 opacity-0",
      )}
    >
      <MessageCircle className="size-5" aria-hidden="true" />
      <span className="hidden sm:inline">Perguntar ao Boca</span>
    </Link>
  );
}
