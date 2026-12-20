"use client";

import { useQuery } from "convex/react";
import { ArrowRight, AtSign, Send } from "lucide-react";
import Link from "next/link";
import { BrandColors } from "@/components/app/brand-colors";
import { UrgentAlertCard } from "@/components/app/urgent-alert";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { useCan } from "@/hooks/use-business";

/** Topo de Posts quando a Hoje está desligada: só o urgente e o que falta ligar. */
export function PostsTop({ business }: { business: Doc<"businesses"> }) {
  return (
    <div className="space-y-3 empty:hidden max-md:[&_a]:min-h-11 max-md:[&_button]:min-h-11">
      <UrgentAlertCard business={business} />
      <MissingConnections business={business} />
      <BrandColors business={business} ask />
    </div>
  );
}

function MissingConnections({ business }: { business: Doc<"businesses"> }) {
  const show = useCan("integracoes_gerir") && !business.isDemo;
  const instagram = useQuery(api.instagram.latest, show ? { businessId: business._id } : "skip");
  const telegram = useQuery(api.telegram.linkStatus, show ? { businessId: business._id } : "skip");
  if (!show || instagram === undefined || telegram === undefined) return null;
  const missing = [
    !instagram?.connected && {
      href: "/configuracoes#integracoes",
      icon: AtSign,
      title: "Conectar o Instagram",
      why: "Para o Ravi postar depois do seu OK.",
    },
    telegram.configured &&
      !telegram.linked && {
        href: "/configuracoes#publicacao",
        icon: Send,
        title: "Conectar o Telegram",
        why: "Para mandar fotos e aprovar posts pelo celular.",
      },
  ].filter((x) => x !== false);
  if (!missing.length) return null;
  return (
    <ul className="grid gap-2 sm:grid-cols-2" aria-label="O que falta conectar">
      {missing.map((m) => (
        <li key={m.href}>
          <Link
            href={m.href}
            className="bg-card hover:bg-muted focus-visible:ring-ember/50 flex min-h-14 items-center gap-3 rounded-xl border p-3 outline-none focus-visible:ring-2"
          >
            <m.icon className="text-ember size-5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{m.title}</span>
              <span className="text-muted-foreground block text-sm">{m.why}</span>
            </span>
            <ArrowRight className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
