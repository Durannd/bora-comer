"use client";

import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, CircleDashed, Loader2, Save } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { IntegrationsConnect } from "@/components/app/integrations-connect";
import { AutoPublishToggle } from "@/components/app/auto-publish-toggle";
import { KnowledgeSection } from "@/components/app/knowledge-section";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";
import { BUSINESS_TYPE_DESCRIPTION, BUSINESS_TYPE_LABEL, BUSINESS_TYPES, businessTypeOf, usesIfood, verticalProfile, type BusinessType } from "@/convex/lib/vertical";

export default function ConfigPage() {
  return (
    <AppShell title="Negócio" subtitle="O contexto que os agentes usam para entender nicho, público e tom — e as integrações conectadas.">
      {(business) => <Config key={business._id} business={business} />}
    </AppShell>
  );
}

/** Conectores em linguagem de dono: o que cada um faz pelo negócio. */
const CONNECTOR_COPY: Record<string, { label: string; what: string }> = {
  llm: { label: "IA dos agentes", what: "o cérebro dos agentes: lê avaliações, escreve respostas e entende fotos reais" },
  gemini_media: { label: "Gemini para áudio/vídeo", what: "opcional quando a Anthropic está ativa: transcreve sua voz no diário e analisa vídeos" },
  firecrawl: { label: "Pesquisa na web", what: "pesquisa concorrentes, eventos e o que falam de você em páginas públicas (Firecrawl)" },
  resend: { label: "Resend", what: "manda o resumo da semana para o seu e-mail" },
  trends: { label: "Google Trends", what: "mostra o que o Brasil está buscando agora" },
  meteo: { label: "Open-Meteo", what: "previsão do tempo da sua cidade, para adaptar posts e agenda" },
  youtube: { label: "YouTube", what: "vídeos em alta para inspirar seus posts" },
  shotstack: { label: "Shotstack", what: "transforma o roteiro da Nina num vídeo pronto (MP4)" },
  instagram: { label: "Instagram", what: "publica seus posts direto no perfil do negócio" },
  gbp: { label: "Google (Perfil da Empresa)", what: "traz todas as avaliações do Google e publica suas respostas" },
  ifood: { label: "iFood", what: "traz as avaliações da sua loja no iFood e publica suas respostas" },
};

function Config({ business }: { business: Doc<"businesses"> }) {
  const update = useMutation(api.businesses.update);
  const integrations = useQuery(api.integrations.status, {});
  const [form, setForm] = useState({
    name: business.name,
    niche: business.niche,
    businessType: businessTypeOf(business),
    neighborhood: business.neighborhood,
    audience: business.audience,
    tone: business.tone,
    goal: business.goal,
    reportEmail: business.reportEmail ?? "",
    menu: business.menuHighlights.join(", "),
    whatsapp: business.ctas.whatsapp ?? "",
  });
  const [saving, setSaving] = useState(false);
  const vertical = verticalProfile(form.businessType);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <Section title="Perfil do negócio">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome">
            <Input value={form.name} onChange={set("name")} />
          </Field>
          <Field label="Tipo de comércio">
            <NativeSelect
              value={form.businessType}
              onChange={(e) => setForm((f) => ({ ...f, businessType: e.target.value as BusinessType }))}
            >
              {BUSINESS_TYPES.map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {BUSINESS_TYPE_LABEL[type]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <span className="text-muted-foreground mt-1 block text-xs">{BUSINESS_TYPE_DESCRIPTION[form.businessType]}</span>
          </Field>
          <Field label="Nicho">
            <Input value={form.niche} onChange={set("niche")} placeholder={vertical.onboardingNichePlaceholder} />
          </Field>
          <Field label="Bairro">
            <Input value={form.neighborhood} onChange={set("neighborhood")} />
          </Field>
          <Field label={vertical.whatsappLabel}>
            <Input value={form.whatsapp} onChange={set("whatsapp")} />
          </Field>
          <Field label="Público" wide>
            <Textarea value={form.audience} onChange={set("audience")} rows={2} />
          </Field>
          <Field label="Tom de voz" wide>
            <Textarea value={form.tone} onChange={set("tone")} rows={2} />
          </Field>
          <Field label={`${vertical.catalogFieldLabel} (separados por vírgula)`} wide>
            <Input value={form.menu} onChange={set("menu")} placeholder={vertical.catalogPlaceholder} />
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
                  businessId: business._id,
                  patch: {
                    name: form.name,
                    niche: form.niche,
                    businessType: form.businessType,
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
                toast.error(errorMessage(error));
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
          {integrations?.filter((i) => i.key !== "ifood" || usesIfood(vertical.type)).map((i) => {
            const copy = CONNECTOR_COPY[i.key];
            const connectorWhat =
              i.key === "meteo" && vertical.type !== "alimentacao"
                ? "previsão do tempo da sua cidade (para adaptar oferta, agenda e conteúdo)"
                : copy?.what;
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
                  <p className="text-muted-foreground text-xs">{copy ? connectorWhat : i.note}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </Section>

      <div id="conectar-fontes" className="lg:col-span-2">
        <IntegrationsConnect businessId={business._id} businessType={vertical.type} />
      </div>

      <AutoPublishToggle businessId={business._id} />

      <KnowledgeSection businessId={business._id} businessType={vertical.type} />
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
