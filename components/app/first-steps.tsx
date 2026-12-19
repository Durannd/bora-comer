"use client";

import { useQuery } from "convex/react";
import { ArrowRight, AtSign, Images, MessageCircle, Store, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { hasFeature } from "@/convex/lib/features";
import { useCan } from "@/hooks/use-business";

type Step = { key: string; done: boolean; href: string; icon: LucideIcon; title: string; why: string };

/** Dias em que o negócio ainda é "novo" e a Hoje mostra os primeiros passos que faltam. */
const NEW_FOR_DAYS = 14;

/**
 * Hoje de um negócio novo (QA N08): em vez de só "Atualizar dados", três primeiros passos clicáveis.
 * Cada passo some quando já foi feito; com os três feitos (ou na demo), o cartão não aparece.
 */
export function FirstSteps({ business }: { business: Doc<"businesses"> }) {
  const canSetUp = useCan("negocio_editar");
  const show = !business.isDemo && canSetUp;
  const instagram = useQuery(api.instagram.latest, show ? { businessId: business._id } : "skip");
  const media = useQuery(api.media.count, show ? { businessId: business._id } : "skip");
  const chat = useQuery(api.telegram.linkStatus, show ? { businessId: business._id } : "skip");
  const stats = useQuery(api.signals.stats, show ? { businessId: business._id } : "skip");
  const page = useQuery(api.close.settings, show ? { businessId: business._id } : "skip");

  if (!show || instagram === undefined || media === undefined || chat === undefined || stats === undefined || page === undefined) return null;
  // Renderizado só no cliente (depois das queries), então ler o relógio aqui não quebra a hidratação.
  // eslint-disable-next-line react-hooks/purity
  const isNew = stats.total === 0 || (business.createdAt ?? 0) > Date.now() - NEW_FOR_DAYS * 86_400_000;
  if (!isNew) return null;

  const steps: Step[] = [
    {
      key: "fotos",
      done: media.total > 0,
      href: "/estudio",
      icon: Images,
      title: "Subir fotos e o cardápio",
      why: "Os posts usam as suas fotos de verdade. Comece com umas 6.",
    },
    {
      key: "pagina",
      done: Boolean(page.store.active),
      href: "/vendas",
      icon: Store,
      title: "Montar sua página pública",
      why: "Escolha vender online ou só mostrar cardápio, horário e contato.",
    },
    {
      key: "instagram",
      done: Boolean(instagram?.connected),
      href: "/configuracoes#integracoes",
      icon: AtSign,
      title: "Conectar o Instagram",
      why: "Para ver como os posts estão indo e publicar com um toque.",
    },
    {
      key: "chat",
      done: chat.linked || chat.hasWhatsapp,
      href: "/configuracoes#publicacao",
      icon: MessageCircle,
      title: "Conversar pelo Telegram",
      why: "Receba avisos e aprove posts direto do celular. Se o WhatsApp já estiver ligado, ele continua valendo.",
    },
  ];

  const visible = steps.filter((s) => s.key !== "pagina" || hasFeature(business, "vendas"));
  const pending = visible.filter((s) => !s.done);
  if (!pending.length) return null;

  return (
    <section aria-labelledby="primeiros-passos-titulo" className="bg-card rounded-2xl border p-5">
      <h2 id="primeiros-passos-titulo" className="font-display text-xl tracking-tight">
        Primeiros passos
      </h2>
      <p className="text-muted-foreground mb-4 text-sm">
        {pending.length === visible.length
          ? `${visible.length} coisas rápidas para a plataforma começar a trabalhar para você.`
          : `Falta${pending.length > 1 ? "m" : ""} ${pending.length} de ${visible.length}.`}
      </p>
      <ol className="space-y-2">
        {pending.map((s) => (
          <li key={s.key}>
            <Link
              href={s.href}
              className="hover:bg-muted focus-visible:ring-ember/50 flex min-h-14 items-center gap-3 rounded-xl border p-3 outline-none focus-visible:ring-2"
            >
              <span className="bg-ember/10 text-ember grid size-10 shrink-0 place-items-center rounded-full" aria-hidden="true">
                <s.icon className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{s.title}</span>
                <span className="text-muted-foreground block text-xs">{s.why}</span>
              </span>
              <ArrowRight className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
