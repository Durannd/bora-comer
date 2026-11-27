"use client";

import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, CircleDashed, FlaskConical, Loader2, RotateCcw, Save } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { IntegrationsConnect } from "@/components/app/integrations-connect";
import { AdminTokenField } from "@/components/app/admin-token-field";
import { AutoPublishToggle } from "@/components/app/auto-publish-toggle";
import { KnowledgeSection } from "@/components/app/knowledge-section";
import { Section } from "@/components/app/ui-bits";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { getAdminToken } from "@/lib/admin-token";

export default function ConfigPage() {
  return (
    <AppShell title="Negócio" subtitle="O contexto que os agentes usam para entender nicho, público e tom — e as integrações conectadas.">
      {(business) => <Config business={business} />}
    </AppShell>
  );
}

/** Conectores em linguagem de dono: o que cada um faz pelo negócio. */
const CONNECTOR_COPY: Record<string, { label: string; what: string }> = {
  gemini: { label: "Gemini", what: "o cérebro dos agentes: lê avaliações, escreve respostas e assiste seus vídeos" },
  firecrawl: { label: "Pesquisa na web", what: "pesquisa concorrentes, eventos e o que falam de você em páginas públicas (Firecrawl)" },
  resend: { label: "Resend", what: "manda o resumo da semana para o seu e-mail" },
  trends: { label: "Google Trends", what: "mostra o que o Brasil está buscando agora" },
  meteo: { label: "Open-Meteo", what: "previsão do tempo da sua cidade (chuva vende delivery)" },
  youtube: { label: "YouTube", what: "vídeos em alta para inspirar seus posts" },
  shotstack: { label: "Shotstack", what: "transforma o roteiro da Nina num vídeo pronto (MP4)" },
  instagram: { label: "Instagram", what: "publica seus posts direto no perfil da casa" },
  gbp: { label: "Google (Perfil da Empresa)", what: "traz todas as avaliações do Google e publica suas respostas" },
  ifood: { label: "iFood", what: "traz as avaliações da sua loja no iFood e publica suas respostas" },
};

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
  const [saving, setSaving] = useState(false);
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
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await update({
                  adminToken: getAdminToken(),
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
              } catch (error) {
                toast.error((error as Error).message);
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? <Loader2 className="animate-spin" /> : <Save />} Salvar
          </Button>
        </div>
      </Section>

      <Section
        title="Conectores"
        hint="Só fontes autorizadas: integrações oficiais, chaves e tokens que você mesmo cola aqui, e páginas públicas."
      >
        {integrations === undefined && (
          <div className="space-y-3" aria-busy="true">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        )}
        <ul className="space-y-3">
          {integrations?.map((i) => {
            const copy = CONNECTOR_COPY[i.key];
            return (
              <li key={i.key} className="flex gap-2.5 text-sm">
                {i.connected ? (
                  <CheckCircle2 className="text-basil mt-0.5 size-4 shrink-0" aria-hidden="true" />
                ) : (
                  <CircleDashed className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium">{copy?.label ?? i.label}</span>
                    {i.connected ? (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-800">Conectado</span>
                    ) : (
                      <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] text-stone-700">Não conectado</span>
                    )}
                  </p>
                  <p className="text-muted-foreground text-xs">{copy ? copy.what : i.note}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </Section>

      <div className="lg:col-span-2">
        <AdminTokenField />
      </div>
      <IntegrationsConnect businessId={business._id} className="lg:col-span-2" />

      <AutoPublishToggle businessId={business._id} />

      <KnowledgeSection businessId={business._id} />

      <section aria-labelledby="zona-demo" className="rounded-2xl border border-dashed border-amber-300 bg-amber-50/50 p-5 lg:col-span-2">
        <h2 id="zona-demo" className="font-display flex items-center gap-2 text-lg">
          <FlaskConical className="size-4 text-amber-700" aria-hidden="true" /> Zona de demonstração
        </h2>
        <p className="text-muted-foreground mt-1 mb-4 max-w-2xl text-sm">
          Volta o restaurante fictício ao estado inicial: apaga avaliações, plano, tendências e posts e recria tudo do zero. As fotos e
          vídeos da biblioteca são mantidos.
        </p>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" disabled={busy} className="bg-white">
              {busy ? <Loader2 className="animate-spin" /> : <RotateCcw />} Recriar demo
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Recriar a demonstração?</AlertDialogTitle>
              <AlertDialogDescription>
                Respostas aprovadas, posts, plano da semana e tendências serão apagados e recriados. A biblioteca de mídia fica. Não dá para
                desfazer.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive hover:bg-destructive/90 text-white"
                onClick={async () => {
                  setBusy(true);
                  try {
                    await reset({ adminToken: getAdminToken() });
                    toast.success("Demo recriada (a biblioteca de mídia foi mantida)");
                  } catch (error) {
                    toast.error((error as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Sim, recriar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </section>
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
