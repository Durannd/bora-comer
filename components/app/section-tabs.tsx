"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useBusiness } from "@/hooks/use-business";
import { navFor, sectionFor } from "@/lib/nav";
import { cn } from "@/lib/utils";

/**
 * Abas da seção atual (ex.: Estúdio → Conteúdo · Parcerias · Personagem), lidas do pathname e do `?aba=` —
 * a página não passa nada. Seção sem abas (Hoje, Reputação, Copiloto) não mostra nada. `data-section` é o
 * ponto de encaixe para a cor de cada área.
 */
export function SectionTabs({ className }: { className?: string }) {
  // useSearchParams pede Suspense para a página poder ser pré-renderizada; até lá, abas sem `?aba=`.
  return (
    <Suspense fallback={<Tabs className={className} aba={null} />}>
      <TabsWithQuery className={className} />
    </Suspense>
  );
}

function TabsWithQuery({ className }: { className?: string }) {
  const aba = useSearchParams().get("aba");
  return <Tabs className={className} aba={aba} />;
}

function Tabs({ className, aba }: { className?: string; aba: string | null }) {
  const pathname = usePathname();
  const business = useBusiness();
  const current = sectionFor(pathname, aba);
  // Só as abas com a flag ligada; enquanto o negócio carrega, nenhuma.
  const section = business ? navFor(business).find((s) => s.key === current?.section.key) : undefined;
  if (!current || !section || section.tabs.length < 2) return null;
  const { tab } = current;
  return (
    <nav aria-label={`Telas de ${section.label}`} data-section={section.key} className={cn("min-w-0", className)}>
      {/* No celular as 4 abas de Inteligência cortavam "Tendências" com uma barra de rolagem cinza embaixo:
          menos respiro e fonte 13 px fazem caber em 390 px; em telas menores rola sem a barra. */}
      <ul className="max-sm:scrollbar-none scrollbar-thin flex overflow-x-auto shadow-[inset_0_-1px_0_var(--border)] sm:gap-1">
        {section.tabs.map((t) => {
          const active = tab?.href === t.href;
          return (
            <li key={t.href} className="shrink-0">
              <Link
                href={t.href}
                scroll={false}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "focus-visible:ring-ring/50 flex min-h-11 items-center rounded-t-lg border-b-2 px-1.5 text-[13px] whitespace-nowrap sm:px-3 sm:text-sm transition-colors focus-visible:ring-3 focus-visible:outline-none md:min-h-10",
                  active
                    ? "text-foreground border-[color:var(--area)] font-semibold"
                    : "text-muted-foreground hover:text-foreground hover:border-border border-transparent",
                )}
              >
                {t.short ? (
                  <>
                    <span className="sm:hidden">{t.short}</span>
                    <span className="max-sm:hidden">{t.label}</span>
                  </>
                ) : (
                  t.label
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
