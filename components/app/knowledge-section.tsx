"use client";

import { useMutation, useQuery } from "convex/react";
import { BookOpen, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";
import { verticalProfile, type BusinessType } from "@/convex/lib/vertical";

const KINDS: Array<{ key: Doc<"knowledge">["kind"]; label: string; hint: string; placeholder: string }> = [
  {
    key: "oferta",
    label: "Ofertas vigentes",
    hint: "Só estas podem aparecer em posts e respostas",
    placeholder: "Ex.: Terça do smash: combo por R$ 39 no WhatsApp",
  },
  { key: "fato", label: "Fatos da casa", hint: "Horários, ingredientes, serviços", placeholder: "Ex.: Pão brioche feito na casa todo dia" },
  {
    key: "nao_fazer",
    label: "Nunca dizer / fazer",
    hint: "Limites que os agentes respeitam",
    placeholder: "Ex.: Não prometer tempo de entrega",
  },
  { key: "historia", label: "História", hint: "O que dá personalidade à marca", placeholder: "Ex.: Começou como food truck em 2022" },
];

function kindsFor(type: BusinessType): typeof KINDS {
  const vertical = verticalProfile(type);
  const byKind: Record<Doc<"knowledge">["kind"], Partial<(typeof KINDS)[number]>> = {
    oferta: {
      label: "Ofertas vigentes",
      hint: `Só estas podem aparecer em posts e respostas sobre ${vertical.itemPlural}`,
      placeholder:
        type === "produtos_fisicos"
          ? "Ex.: Fone bluetooth X200 por R$ 89 esta semana no WhatsApp"
          : type === "servicos"
            ? "Ex.: Limpeza de pele por R$ 120 nesta semana — agende pelo WhatsApp"
            : "Ex.: Terça do smash: combo por R$ 39 no WhatsApp",
    },
    fato: {
      label: type === "alimentacao" ? "Fatos da casa" : "Fatos do negócio",
      hint:
        type === "produtos_fisicos"
          ? "Horários, garantia, entrega, variedade"
          : type === "servicos"
            ? "Horários, duração, regras de agenda"
            : "Horários, ingredientes, serviços",
      placeholder:
        type === "produtos_fisicos"
          ? "Ex.: Entregamos no centro no mesmo dia para pedidos até 15h"
          : type === "servicos"
            ? "Ex.: Atendimento a domicílio precisa ser agendado com 24h"
            : "Ex.: Pão brioche feito na casa todo dia",
    },
    nao_fazer: {
      placeholder:
        type === "produtos_fisicos"
          ? "Ex.: Não prometer prazo de entrega"
          : type === "servicos"
            ? "Ex.: Não prometer horário sem confirmar agenda"
            : "Ex.: Não prometer tempo de entrega",
    },
    historia: {
      placeholder:
        type === "alimentacao" ? "Ex.: Começou como food truck em 2022" : "Ex.: Negócio familiar aberto no bairro em 2018",
    },
  };
  return KINDS.map((kind) => ({ ...kind, ...byKind[kind.key] }));
}

/** Base de conhecimento humana: alimenta Lia, Nina, Maya e a trava anti-promessa. */
export function KnowledgeSection({
  businessId,
  businessType = "alimentacao",
}: {
  businessId: Id<"businesses">;
  businessType?: BusinessType;
}) {
  const items = useQuery(api.knowledge.list, { businessId });
  const add = useMutation(api.knowledge.add);
  const remove = useMutation(api.knowledge.remove);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const kinds = kindsFor(businessType);

  return (
    <Section
      className="lg:col-span-2"
      title="O que os agentes sabem sobre você"
      hint="Base de conhecimento: os agentes só afirmam o que está aqui. Oferta que não estiver em “Ofertas vigentes” é barrada pela trava."
      action={<BookOpen className="text-muted-foreground size-5" aria-hidden="true" />}
    >
      <div className="grid gap-4 md:grid-cols-2">
        {kinds.map((k) => {
          const list = items?.filter((i) => i.kind === k.key) ?? [];
          return (
            <div key={k.key} className="rounded-xl border p-4">
              <p className="font-medium">{k.label}</p>
              <p className="text-muted-foreground mb-2 text-xs">{k.hint}</p>
              <ul className="mb-2 space-y-1.5">
                {list.map((i) => (
                  <li key={i._id} className="bg-muted/60 group flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-sm">
                    <span className="flex-1">{i.text}</span>
                    <button
                      aria-label={`Remover: ${i.text}`}
                      className="text-muted-foreground hover:text-destructive touch-hit rounded-md p-1"
                      onClick={() =>
                        remove({ id: i._id }).catch((e) => toast.error(errorMessage(e, "Não foi possível remover")))
                      }
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </li>
                ))}
                {items && list.length === 0 && <li className="text-muted-foreground text-xs italic">Nada cadastrado.</li>}
              </ul>
              <form
                className="flex gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const text = drafts[k.key]?.trim();
                  if (!text) return;
                  try {
                    await add({ businessId, kind: k.key, text });
                    setDrafts((d) => ({ ...d, [k.key]: "" }));
                  } catch (error) {
                    toast.error(errorMessage(error));
                  }
                }}
              >
                <Input
                  aria-label={`Adicionar em ${k.label}`}
                  placeholder={k.placeholder}
                  value={drafts[k.key] ?? ""}
                  onChange={(e) => setDrafts((d) => ({ ...d, [k.key]: e.target.value }))}
                  maxLength={240}
                />
                <Button type="submit" size="icon" variant="outline" aria-label={`Adicionar em ${k.label}`}>
                  <Plus />
                </Button>
              </form>
            </div>
          );
        })}
      </div>
    </Section>
  );
}
