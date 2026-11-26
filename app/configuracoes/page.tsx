"use client";

import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, CircleDashed, Loader2, RotateCcw, Save } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";

export default function ConfigPage() {
  return (
    <AppShell title="Negócio" subtitle="O contexto que os agentes usam para entender nicho, público e tom — e as integrações conectadas.">
      {(business) => <Config business={business} />}
    </AppShell>
  );
}

function Config({ business }: { business: Doc<"businesses"> }) {
  const update = useMutation(api.businesses.update);
  const reset = useMutation(api.seed.resetDemo);
  const integrations = useQuery(api.integrations.status, {});
  const [form, setForm] = useState({
    name: business.name,
    niche: business.niche,
    neighborhood: business.neighborhood,
    audience: business.audience,
    tone: business.tone,
    goal: business.goal,
    reportEmail: business.reportEmail ?? "",
    menu: business.menuHighlights.join(", "),
    whatsapp: business.ctas.whatsapp ?? "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <Section title="Perfil do negócio">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome">
            <Input value={form.name} onChange={set("name")} />
          </Field>
          <Field label="Nicho">
            <Input value={form.niche} onChange={set("niche")} />
          </Field>
          <Field label="Bairro">
            <Input value={form.neighborhood} onChange={set("neighborhood")} />
          </Field>
          <Field label="WhatsApp de pedidos">
            <Input value={form.whatsapp} onChange={set("whatsapp")} />
          </Field>
          <Field label="Público" wide>
            <Textarea value={form.audience} onChange={set("audience")} rows={2} />
          </Field>
          <Field label="Tom de voz" wide>
            <Textarea value={form.tone} onChange={set("tone")} rows={2} />
          </Field>
          <Field label="Destaques do cardápio (separados por vírgula)" wide>
            <Input value={form.menu} onChange={set("menu")} />
          </Field>
          <Field label="Objetivo principal" wide>
            <Input value={form.goal} onChange={set("goal")} />
          </Field>
          <Field label="E-mail do relatório semanal" wide>
            <Input type="email" value={form.reportEmail} onChange={set("reportEmail")} placeholder="dono@exemplo.com" />
          </Field>
        </div>
        <div className="mt-5 flex gap-2">
          <Button
            onClick={async () => {
              await update({
                businessId: business._id,
                patch: {
                  name: form.name,
                  niche: form.niche,
                  neighborhood: form.neighborhood,
                  audience: form.audience,
                  tone: form.tone,
                  goal: form.goal,
                  reportEmail: form.reportEmail || undefined,
                  menuHighlights: form.menu
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                  ctas: { ...business.ctas, whatsapp: form.whatsapp || undefined },
                },
              });
              toast.success("Perfil salvo — os próximos ciclos usam esse contexto");
            }}
          >
            <Save /> Salvar
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await reset({});
              setBusy(false);
              toast.success("Demo recriada (a biblioteca de mídia foi mantida)");
            }}
          >
            {busy ? <Loader2 className="animate-spin" /> : <RotateCcw />} Recriar demo
          </Button>
        </div>
      </Section>

      <Section title="Conectores" hint="Só fontes autorizadas: APIs oficiais, OAuth do dono e páginas públicas.">
        <ul className="space-y-3">
          {integrations?.map((i) => (
            <li key={i.key} className="flex gap-2.5 text-sm">
              {i.connected ? (
                <CheckCircle2 className="text-basil mt-0.5 size-4 shrink-0" />
              ) : (
                <CircleDashed className="text-muted-foreground mt-0.5 size-4 shrink-0" />
              )}
              <div>
                <p className="font-medium">{i.label}</p>
                <p className="text-muted-foreground text-xs">{i.note}</p>
              </div>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

function Field({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <label className={wide ? "sm:col-span-2" : undefined}>
      <span className="text-muted-foreground mb-1 block text-xs">{label}</span>
      {children}
    </label>
  );
}
