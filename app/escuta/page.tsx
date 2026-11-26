"use client";

import { useMutation, useQuery } from "convex/react";
import { Check, MessageSquareReply, Star } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { relativeTime, SOURCE_LABEL, THEME_LABEL } from "@/lib/agents";
import { cn } from "@/lib/utils";

export default function EscutaPage() {
  return (
    <AppShell
      title="Escuta"
      subtitle="Google, iFood, Instagram e Reclame Aqui numa caixa só. A Lia classifica tudo e deixa a resposta pronta — você só aprova."
    >
      {(business) => <Inbox business={business} />}
    </AppShell>
  );
}

const SENTIMENT_STYLE: Record<string, string> = {
  positivo: "bg-emerald-50 text-emerald-800",
  neutro: "bg-stone-100 text-stone-700",
  negativo: "bg-red-50 text-red-800",
};

function Inbox({ business }: { business: Doc<"businesses"> }) {
  const [source, setSource] = useState<string | undefined>();
  const [theme, setTheme] = useState<string | undefined>();
  const [sentiment, setSentiment] = useState<string | undefined>();
  const signals = useQuery(api.signals.list, { businessId: business._id, source, theme, sentiment });
  const stats = useQuery(api.signals.stats, { businessId: business._id });

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <div className="space-y-4">
        <Section title="Temas">
          <ul className="space-y-1.5">
            {stats?.themes.map((t) => (
              <li key={t.theme}>
                <button
                  onClick={() => setTheme(theme === t.theme ? undefined : t.theme)}
                  className={cn(
                    "hover:bg-muted flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm",
                    theme === t.theme && "bg-accent",
                  )}
                >
                  <span className="flex-1">{THEME_LABEL[t.theme] ?? t.theme}</span>
                  <span className="flex h-1.5 w-16 overflow-hidden rounded-full bg-stone-100">
                    <span className="bg-destructive/80" style={{ width: `${(t.negative / t.total) * 100}%` }} />
                    <span className="bg-basil/80" style={{ width: `${(t.positive / t.total) * 100}%` }} />
                  </span>
                  <span className="text-muted-foreground w-5 text-right text-xs tabular-nums">{t.total}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Filtros">
          <Chips
            options={Object.keys(SOURCE_LABEL).filter((s) => stats?.bySource.some((b) => b.source === s))}
            labels={SOURCE_LABEL}
            value={source}
            onChange={setSource}
          />
          <div className="mt-3">
            <Chips
              options={["negativo", "neutro", "positivo"]}
              labels={{ negativo: "Negativos", neutro: "Neutros", positivo: "Positivos" }}
              value={sentiment}
              onChange={setSentiment}
            />
          </div>
        </Section>
        <p className="text-muted-foreground px-1 text-[11px] leading-relaxed">
          LGPD: guardamos só texto, nota e data. O autor vira um pseudônimo e não republicamos avaliações. Na demo, todas as avaliações são
          sintéticas.
        </p>
      </div>

      <div className="space-y-3">
        {signals === undefined ? null : signals.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nada com esses filtros.</p>
        ) : (
          signals.map((s) => <SignalCard key={s._id} signal={s} />)
        )}
      </div>
    </div>
  );
}

function Chips({
  options,
  labels,
  value,
  onChange,
}: {
  options: string[];
  labels: Record<string, string>;
  value?: string;
  onChange: (v?: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o}
          onClick={() => onChange(value === o ? undefined : o)}
          className={cn(
            "rounded-full border px-2.5 py-1 text-xs",
            value === o ? "bg-foreground text-background border-foreground" : "hover:bg-muted",
          )}
        >
          {labels[o] ?? o}
        </button>
      ))}
    </div>
  );
}

function SignalCard({ signal }: { signal: Doc<"signals"> }) {
  const approve = useMutation(api.signals.approveReply);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(signal.replyDraft ?? "");
  return (
    <article className="bg-card rise-in rounded-2xl border p-4">
      <header className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium">{SOURCE_LABEL[signal.source]}</span>
        {typeof signal.rating === "number" && (
          <span className="flex items-center gap-0.5 text-amber-600">
            {Array.from({ length: 5 }, (_, i) => (
              <Star key={i} className={cn("size-3", i < signal.rating! ? "fill-current" : "opacity-25")} />
            ))}
          </span>
        )}
        <span className="text-muted-foreground">
          {signal.author} · {relativeTime(signal.date)}
        </span>
        {signal.sentiment && <span className={cn("rounded-full px-2 py-0.5", SENTIMENT_STYLE[signal.sentiment])}>{signal.sentiment}</span>}
        {signal.themes?.map((t) => (
          <span key={t} className="text-muted-foreground rounded-full border px-2 py-0.5">
            {THEME_LABEL[t] ?? t}
          </span>
        ))}
      </header>
      <p className="text-[15px] leading-relaxed">{signal.text}</p>
      {signal.replyDraft && (
        <div
          className={cn(
            "mt-3 rounded-xl border-l-4 p-3 text-sm",
            signal.replyStatus === "aprovada" ? "border-basil bg-emerald-50/60" : "border-mustard bg-amber-50/60",
          )}
        >
          <p className="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs">
            <MessageSquareReply className="size-3.5" />
            {signal.replyStatus === "aprovada" ? "Resposta aprovada" : "Rascunho da Lia"}
          </p>
          {editing ? (
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} className="bg-white" rows={3} />
          ) : (
            <p>{signal.replyDraft}</p>
          )}
          {signal.replyStatus !== "aprovada" && (
            <div className="mt-2 flex gap-2">
              <Button
                size="sm"
                className="bg-basil hover:bg-basil/90 text-white"
                onClick={async () => {
                  await approve({ signalId: signal._id, text: editing ? draft : signal.replyDraft! });
                  setEditing(false);
                  toast.success("Resposta aprovada");
                }}
              >
                <Check /> Aprovar
              </Button>
              <Button size="sm" variant="outline" onClick={() => setEditing(!editing)}>
                {editing ? "Cancelar" : "Editar"}
              </Button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
