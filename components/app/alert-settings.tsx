"use client";

// "Alertas e coleta automática" (em Ajustes → Negócio): opt-in de e-mail (só o dono; o e-mail é o da conta),
// horário silencioso e frequência da coleta automática por fonte. Na demo (sem dono), só a explicação; o botão
// de simular uma avaliação negativa fica na Reputação, onde o alerta aparece.
import { useMutation, useQuery } from "convex/react";
import { BellRing, Loader2, Save } from "lucide-react";
import { useState } from "react";
import { useFeature, useMembership } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { toast } from "sonner";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";

type Freq = "6h" | "24h" | "off";
const FREQ_LABEL: Record<Freq, string> = { "6h": "a cada 6 h", "24h": "1 vez por dia", off: "desligada" };
const SOURCES: Array<{ key: "google_places" | "instagram" | "apify"; label: string }> = [
  { key: "google_places", label: "Google (API oficial)" },
  { key: "instagram", label: "Instagram (comentários)" },
  { key: "apify", label: "Apify (Maps, iFood, Reclame Aqui · custa por execução)" },
];

export function SimulateNegativeButton({ business }: { business: Doc<"businesses"> }) {
  const simulate = useMutation(api.alerts.simulateNegative);
  const say = useRaviVoice();
  const [busy, setBusy] = useState(false);
  if (!business.isDemo) return null;
  return (
    <Button
      size="sm"
      variant="outline"
      className="h-auto min-h-11 whitespace-normal md:min-h-8"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await simulate({ businessId: business._id });
          toast.success(say("Avaliação 1★ de exemplo chegou. Em alguns segundos a Lia escreve a resposta e o alerta aparece em Hoje."));
        } catch (error) {
          toast.error(errorMessage(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <BellRing />} Simular avaliação ruim
    </Button>
  );
}

export function AlertSettings({ business }: { business: Doc<"businesses"> }) {
  const role = useMembership()?.role;
  const advanced = useFeature("ajustes_avancados");
  if (business.isDemo) {
    return (
      <Section title="Alertas" hint="No negócio real, o dono recebe e-mail quando chega nota ruim e a coleta roda sozinha.">
        <p className="text-muted-foreground text-xs">
          Restaurante de exemplo: a coleta automática não roda aqui. Para ver um alerta chegar, use “Simular avaliação ruim” em
          Avaliações.
        </p>
      </Section>
    );
  }
  if (role !== "dono") {
    return (
      <Section title={advanced ? "Alertas e coleta automática" : "Avisos"}>
        <p className="text-muted-foreground text-xs">
          {advanced ? "Só o dono do negócio liga os alertas por e-mail e a coleta automática." : "Só o dono do negócio muda os avisos."}
        </p>
      </Section>
    );
  }
  return <OwnerSettings business={business} />;
}

type Settings = NonNullable<ReturnType<typeof useQuery<typeof api.alerts.getSettings>>>;
type Form = { emailNegative: boolean; quietStart: number; quietEnd: number; autoSync: Record<"google_places" | "instagram" | "apify", Freq> };

function OwnerSettings({ business }: { business: Doc<"businesses"> }) {
  const settings = useQuery(api.alerts.getSettings, { businessId: business._id });
  if (!settings) {
    return (
      <Section title="Alertas e coleta automática">
        <div className="space-y-3" role="status" aria-label="Carregando">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-4/5" />
        </div>
      </Section>
    );
  }
  return <OwnerForm business={business} settings={settings} />;
}

function OwnerForm({ business, settings }: { business: Doc<"businesses">; settings: Settings }) {
  const save = useMutation(api.alerts.saveSettings);
  const advanced = useFeature("ajustes_avancados");
  const say = useRaviVoice();
  const [form, setForm] = useState<Form>({
    emailNegative: settings.emailNegative,
    quietStart: settings.quietStart,
    quietEnd: settings.quietEnd,
    autoSync: settings.autoSync as Form["autoSync"],
  });
  const [busy, setBusy] = useState(false);

  return (
    <Section
      title={advanced ? "Alertas e coleta automática" : "Avisos"}
      hint={
        advanced
          ? "Com a fonte conectada, a coleta roda sozinha e você é avisado quando chega nota ruim. Sem spam: no máximo 1 e-mail a cada 2 h."
          : "Quando chegar uma avaliação ruim, o Ravi avisa você por e-mail."
      }
    >
      <div className="space-y-4 text-sm">
          <label className="flex items-start gap-3">
            <Switch
              checked={form.emailNegative}
              onCheckedChange={(on) => setForm({ ...form, emailNegative: on })}
              aria-label="Me avise por e-mail quando chegar avaliação negativa"
            />
            <span>
              Me avise por e-mail quando chegar avaliação negativa
              <span className="text-muted-foreground block text-xs">
                Vai para {settings.email ?? "o e-mail da sua conta"}. {say("O e-mail traz o trecho e a resposta da Lia; aprovar é no app.", "O e-mail já traz uma resposta pronta.")}
              </span>
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span>{advanced ? "Horário silencioso das" : "Não me avise das"}</span>
            <HourSelect value={form.quietStart} onChange={(h) => setForm({ ...form, quietStart: h })} label="Início do horário silencioso" />
            <span>às</span>
            <HourSelect value={form.quietEnd} onChange={(h) => setForm({ ...form, quietEnd: h })} label="Fim do horário silencioso" />
          </div>
          {advanced && (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-xs font-medium">Coleta automática</legend>
            {SOURCES.map((s) => (
              <div key={s.key} className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0">{s.label}</span>
                <select
                  className="bg-background min-h-9 shrink-0 rounded-lg border px-2"
                  value={form.autoSync[s.key]}
                  aria-label={`Coleta automática: ${s.label}`}
                  onChange={(e) => setForm({ ...form, autoSync: { ...form.autoSync, [s.key]: e.target.value as Freq } })}
                >
                  {(Object.keys(FREQ_LABEL) as Freq[]).map((f) => (
                    <option key={f} value={f}>
                      {FREQ_LABEL[f]}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            <p className="text-muted-foreground text-[11px]">
              Só roda para fonte já conectada e coletada uma vez. A primeira coleta traz o histórico e não gera alerta.
            </p>
          </fieldset>
          )}
          <Button
            size="sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await save({ businessId: business._id, ...form });
                toast.success(advanced ? "Alertas salvos" : "Avisos salvos");
              } catch (error) {
                toast.error(errorMessage(error));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Save />} Salvar
          </Button>
      </div>
    </Section>
  );
}

function HourSelect({ value, onChange, label }: { value: number; onChange: (h: number) => void; label: string }) {
  return (
    <select className="bg-background min-h-9 rounded-lg border px-2" value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))}>
      {Array.from({ length: 24 }, (_, h) => (
        <option key={h} value={h}>
          {String(h).padStart(2, "0")}h
        </option>
      ))}
    </select>
  );
}
