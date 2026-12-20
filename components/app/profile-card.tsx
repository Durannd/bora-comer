"use client";

import { Check, CircleDashed, HelpCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Campo } from "@/components/app/campo";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  cleanColors,
  colorLabel,
  FIELD_LABELS,
  hoursText,
  hoursToRows,
  isEmpty,
  parseSpokenHours,
  progressOf,
  REQUIRED_FIELDS,
  type FieldKey,
  type FieldStatus,
  type Profile,
  type ProfileState,
} from "@/convex/lib/onboardingProfile";
import { arrobaDoInstagram, mascaraTelefone, mostrarTelefone, problemaInstagram, problemaSite, problemaTelefone, telefoneParaGuardar } from "@/lib/campos";
import { cn } from "@/lib/utils";

/** Grupos do cartão, na ordem em que o dono pensa no negócio. */
const GROUPS: Array<{ title: string; fields: FieldKey[] }> = [
  { title: "O básico", fields: ["name", "niche", "city", "neighborhood", "address"] },
  { title: "Quando e onde falar com vocês", fields: ["hours", "whatsapp", "instagram", "ifood", "site"] },
  { title: "O que vocês vendem", fields: ["menu", "offers", "differentials"] },
  { title: "O jeito da casa", fields: ["audience", "tone", "colors", "style", "competitors"] },
];

const LIST_FIELDS: FieldKey[] = ["menu", "offers", "differentials", "competitors"];

export function displayValue(profile: Profile, key: FieldKey): string {
  if (key === "hours") return hoursText(profile.hours);
  if (key === "colors") return profile.colors.map(colorLabel).join(" · ");
  const value = profile[key];
  return Array.isArray(value) ? value.join(" · ") : String(value ?? "");
}

const STATUS_COPY: Record<FieldStatus, string> = { entendido: "entendido", a_confirmar: "a confirmar", faltando: "faltando" };

function StatusPill({ status }: { status: FieldStatus }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
        status === "entendido" && "bg-basil/12 text-basil",
        status === "a_confirmar" && "bg-mustard/20 text-[#8a5a10] dark:text-mustard",
        status === "faltando" && "text-muted-foreground border border-dashed",
      )}
    >
      {status === "entendido" ? (
        <Check className="size-3" aria-hidden="true" />
      ) : status === "a_confirmar" ? (
        <HelpCircle className="size-3" aria-hidden="true" />
      ) : (
        <CircleDashed className="size-3" aria-hidden="true" />
      )}
      {STATUS_COPY[status]}
    </span>
  );
}

/** Cartão do negócio ao vivo: cada campo aparece com uma animação suave quando a gente entende. */
export function LiveCard({ state, working }: { state: ProfileState; working?: boolean }) {
  const { profile, status } = state;
  const { done, total } = progressOf(state);
  const pct = Math.round((done / total) * 100);
  return (
    <section aria-label="Cartão do seu negócio" className="bg-card relative overflow-hidden rounded-3xl border shadow-sm">
      <div className="from-ember-soft/80 bg-gradient-to-br to-transparent px-5 pt-5 pb-4">
        <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Cartão do negócio</p>
        <h2 key={profile.name || "sem-nome"} className="font-display rise-in mt-1 text-2xl leading-tight tracking-tight">
          {profile.name || <span className="text-muted-foreground/70">Seu negócio</span>}
        </h2>
        {(profile.niche || profile.city) && (
          <p key={`${profile.niche}${profile.city}`} className="text-muted-foreground rise-in mt-0.5 text-sm">
            {[profile.niche, [profile.neighborhood, profile.city].filter(Boolean).join(", ")].filter(Boolean).join(" em ")}
          </p>
        )}
        {profile.colors.length > 0 && (
          <div className="rise-in mt-3 flex gap-1.5" aria-label="Cores da casa">
            {profile.colors.map((c) => (
              <span key={c} className="size-5 rounded-full border shadow-sm" style={{ background: c }} title={c} />
            ))}
          </div>
        )}
        <div className="mt-4 flex items-center gap-2 text-xs">
          <span className="bg-muted relative h-1.5 flex-1 overflow-hidden rounded-full" aria-hidden="true">
            <span className="bg-ember absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out" style={{ width: `${pct}%` }} />
          </span>
          <span className="text-muted-foreground tabular-nums" aria-live="polite">
            {working ? "lendo…" : `${done} de ${total}`}
          </span>
        </div>
      </div>
      <div className="divide-y">
        {GROUPS.map((g) => (
          <div key={g.title} className="px-5 py-3">
            <p className="text-muted-foreground mb-1.5 text-[11px] font-medium tracking-wide uppercase">{g.title}</p>
            <dl className="space-y-1.5">
              {g.fields.map((key) => {
                const value = displayValue(profile, key);
                const st = isEmpty(profile[key]) ? "faltando" : status[key];
                return (
                  <div key={key} className="flex items-start justify-between gap-3 text-sm">
                    <dt className="text-muted-foreground w-28 shrink-0 pt-0.5 text-xs">{FIELD_LABELS[key]}</dt>
                    <dd className="min-w-0 flex-1">
                      {value ? (
                        <span key={value} className="rise-in block break-words">
                          {value}
                        </span>
                      ) : (
                        <span className="text-muted-foreground/60">…</span>
                      )}
                    </dd>
                    <StatusPill status={st} />
                  </div>
                );
              })}
            </dl>
          </div>
        ))}
      </div>
      {working && <div className="via-ember/60 absolute inset-x-0 top-0 h-0.5 animate-pulse bg-gradient-to-r from-transparent to-transparent" aria-hidden="true" />}
    </section>
  );
}

/** Mostra "(11) 95271-9041" e devolve no formato do cartão ("+55 11 95271-9041"). */
function Telefone({ id, rotulo, valor, onValor }: { id: string; rotulo: ReactNode; valor: string; onValor: (v: string) => void }) {
  const [inicial] = useState(() => mostrarTelefone(valor));
  const [texto, setTexto] = useState(inicial);
  return (
    <Campo
      id={id}
      rotulo={rotulo}
      type="tel"
      autoComplete="off"
      placeholder="(11) 95271-9041"
      mascara={mascaraTelefone}
      problema={texto === inicial ? undefined : problemaTelefone}
      valor={texto}
      onValor={(v) => {
        setTexto(v);
        onValor(v === inicial ? valor : telefoneParaGuardar(v));
      }}
    />
  );
}

/** Revisão final: tudo num lugar, editável na hora. Editar um campo marca como "entendido". */
export function ReviewForm({ state, onChange }: { state: ProfileState; onChange: (next: ProfileState) => void }) {
  const { profile, status } = state;
  const [hoursDraft, setHoursDraft] = useState(() => hoursText(profile.hours));
  const [hoursError, setHoursError] = useState(false);

  const set = (key: FieldKey, value: Profile[FieldKey]) =>
    onChange({ profile: { ...profile, [key]: value }, status: { ...status, [key]: isEmpty(value) ? "faltando" : "entendido" } });

  const commitHours = () => {
    if (!hoursDraft.trim()) {
      setHoursError(false);
      set("hours", []);
      return;
    }
    const rows = hoursToRows(parseSpokenHours(hoursDraft));
    setHoursError(!rows.length);
    if (rows.length) {
      set("hours", rows);
      setHoursDraft(hoursText(rows));
    }
  };

  return (
    <div className="space-y-6">
      {GROUPS.map((g) => (
        <fieldset key={g.title} className="bg-card rounded-2xl border p-4 sm:p-5">
          <legend className="text-muted-foreground px-1 text-xs font-medium tracking-wide uppercase">{g.title}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {g.fields.map((key) => {
              const st = isEmpty(profile[key]) ? "faltando" : status[key];
              const required = REQUIRED_FIELDS.includes(key);
              const wide = LIST_FIELDS.includes(key) || ["audience", "tone", "hours", "address", "style"].includes(key);
              const id = `rev-${key}`;
              return (
                <div key={key} className={cn("text-sm", wide && "sm:col-span-2")}>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label htmlFor={id} className="text-sm">
                      {FIELD_LABELS[key]}
                      {required && <span className="text-ember"> *</span>}
                      {LIST_FIELDS.includes(key) && <span className="text-muted-foreground/70"> (um por linha)</span>}
                    </label>
                    <span className="flex items-center gap-1.5">
                      {st === "a_confirmar" && (
                        <button
                          type="button"
                          className="text-basil hover:bg-basil/10 inline-flex min-h-7 items-center gap-1 rounded-full px-2 text-[11px] font-medium"
                          onClick={() => onChange({ profile, status: { ...status, [key]: "entendido" } })}
                          aria-label={`Confirmar ${FIELD_LABELS[key].toLowerCase()}`}
                        >
                          <Check className="size-3" aria-hidden="true" /> Confirmar
                        </button>
                      )}
                      <StatusPill status={st} />
                    </span>
                  </div>
                  {key === "hours" ? (
                    <>
                      <Input
                        id={id}
                        value={hoursDraft}
                        onChange={(e) => setHoursDraft(e.target.value)}
                        onBlur={commitHours}
                        placeholder="Ex.: terça a domingo, das 18h às 23h"
                        aria-invalid={hoursError}
                        className="max-md:h-11"
                      />
                      {hoursError && <p className="text-destructive mt-1 text-xs">Não entendi esse horário. Tente “segunda a sábado, 9h às 18h”.</p>}
                    </>
                  ) : LIST_FIELDS.includes(key) ? (
                    <Textarea
                      id={id}
                      rows={Math.max(2, (profile[key] as string[]).length)}
                      value={(profile[key] as string[]).join("\n")}
                      onChange={(e) => set(key, e.target.value.split("\n").map((s) => s.trimStart()))}
                      onBlur={() => set(key, (profile[key] as string[]).map((s) => s.trim()).filter(Boolean))}
                    />
                  ) : key === "colors" ? (
                    <div className="flex items-center gap-2">
                      <Input
                        id={id}
                        defaultValue={profile.colors.map((c) => (colorLabel(c) === "cor personalizada" ? c : colorLabel(c))).join(", ")}
                        onBlur={(e) => set("colors", cleanColors(e.target.value.split(/[,;]| e /)))}
                        placeholder="Ex.: vermelho, preto"
                        className="max-md:h-11"
                      />
                      {profile.colors.map((c) => (
                        <span key={c} className="size-6 shrink-0 rounded-full border" style={{ background: c }} title={c} />
                      ))}
                    </div>
                  ) : key === "audience" || key === "tone" ? (
                    <Textarea id={id} rows={2} value={profile[key]} onChange={(e) => set(key, e.target.value)} />
                  ) : key === "whatsapp" ? (
                    <Telefone id={id} rotulo={null} valor={profile.whatsapp} onValor={(v) => set(key, v)} />
                  ) : key === "instagram" ? (
                    <Campo
                      id={id}
                      rotulo={null}
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="@minhaloja"
                      arrumar={arrobaDoInstagram}
                      problema={problemaInstagram}
                      valor={profile.instagram}
                      onValor={(v) => set(key, v)}
                    />
                  ) : key === "site" ? (
                    <Campo
                      id={id}
                      rotulo={null}
                      inputMode="url"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="www.minhaloja.com.br"
                      problema={problemaSite}
                      valor={profile.site}
                      onValor={(v) => set(key, v)}
                    />
                  ) : (
                    <Input
                      id={id}
                      autoComplete={key === "city" ? "address-level2" : key === "address" ? "street-address" : undefined}
                      value={String(profile[key] ?? "")}
                      onChange={(e) => set(key, e.target.value)}
                      required={required}
                      className="max-md:h-11"
                    />
                  )}
                </div>
              );
            })}
            {g.fields.includes("whatsapp") && (
              <div className="text-sm">
                <Telefone id="rev-phone" rotulo="Outro telefone (opcional)" valor={profile.phone} onValor={(phone) => onChange({ profile: { ...profile, phone }, status })} />
              </div>
            )}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
