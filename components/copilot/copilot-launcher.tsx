"use client";

import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { hasLauncher } from "@/lib/nav";
import { cn } from "@/lib/utils";

/**
 * Botão flutuante para abrir o copiloto de qualquer tela. Para não cobrir botões no meio da página:
 * no topo é a pílula "Perguntar ao Ravi"; no meio da página some ao rolar para baixo e volta como ícone ao
 * rolar para cima; no fim (espaço reservado no AppShell) reaparece. Não aparece no copiloto nem no plano.
 */
export function CopilotLauncher() {
  const pathname = usePathname();
  const say = useRaviVoice();
  const [hidden, setHidden] = useState(false);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const root = document.documentElement;
      // Perto do fim a página tem espaço reservado (padding do AppShell): ali o botão não cobre nada.
      const nearEnd = y + window.innerHeight >= root.scrollHeight - 160;
      setCompact(y > 80);
      // No meio da página: rolar para baixo esconde, rolar para cima mostra (sem voltar sozinho por cima de um botão).
      if (y <= 80 || nearEnd) setHidden(false);
      else if (Math.abs(y - lastY) > 6) setHidden(y > lastY);
      lastY = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!hasLauncher(pathname)) return null;
  return (
    <Link
      href="/copiloto"
      aria-label="Perguntar ao Ravi"
      title={say("Perguntar ao Assistente", "Falar com o Ravi")}
      className={cn(
        "bg-ember focus-visible:ring-ring/50 fixed right-4 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 flex size-12 items-center justify-center gap-2 rounded-full text-sm font-medium text-white shadow-lg transition-all duration-300 hover:scale-105 focus-visible:translate-y-0 focus-visible:opacity-100 focus-visible:ring-3 focus-visible:outline-none motion-reduce:transition-none md:right-6 md:bottom-6",
        !compact && "sm:size-auto sm:px-4 sm:py-3",
        hidden && "pointer-events-none translate-y-24 opacity-0",
      )}
    >
      <MessageCircle className="size-5" aria-hidden="true" />
      <span className={cn("hidden", !compact && "sm:inline")}>Perguntar ao Ravi</span>
    </Link>
  );
}
