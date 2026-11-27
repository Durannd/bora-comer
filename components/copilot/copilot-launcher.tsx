"use client";

import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Botão flutuante para abrir o copiloto de qualquer tela. */
export function CopilotLauncher() {
  const pathname = usePathname();
  if (pathname.startsWith("/copiloto")) return null;
  return (
    <Link
      href="/copiloto"
      aria-label="Abrir o copiloto"
      className="bg-ember fixed right-4 bottom-20 z-30 flex items-center gap-2 rounded-full px-4 py-3 text-sm font-medium text-white shadow-lg transition-transform hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none md:right-6 md:bottom-6"
    >
      <MessageCircle className="size-5" aria-hidden="true" />
      <span className="hidden sm:inline">Perguntar ao Boca</span>
    </Link>
  );
}
