"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { sectionFor } from "@/lib/nav";
import { cn } from "@/lib/utils";

/**
 * Abas da seção atual (ex.: Conteúdo → Estúdio · Ideias · Parcerias), lidas do pathname — a página não
 * passa nada. Seção sem abas (Reputação, Copiloto) não mostra nada. `data-section` é o ponto de encaixe
 * para a cor de cada área.
 */
export function SectionTabs({ className }: { className?: string }) {
  const pathname = usePathname();
  const current = sectionFor(pathname);
  if (!current || current.section.tabs.length < 2) return null;
  const { section, tab } = current;
  return (
    <nav aria-label={`Telas de ${section.label}`} data-section={section.key} className={cn("min-w-0", className)}>
      <ul className="scrollbar-thin flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_var(--border)]">
        {section.tabs.map((t) => {
          const active = tab?.href === t.href;
          return (
            <li key={t.href} className="shrink-0">
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "focus-visible:ring-ring/50 flex min-h-11 items-center rounded-t-lg border-b-2 px-3 text-sm whitespace-nowrap transition-colors focus-visible:ring-3 focus-visible:outline-none md:min-h-10",
                  active
                    ? "text-foreground border-[color:var(--area)] font-semibold"
                    : "text-muted-foreground hover:text-foreground hover:border-border border-transparent",
                )}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
