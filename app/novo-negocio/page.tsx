"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { Check, Loader2, Store } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { SignInScreen } from "@/components/app/sign-in-screen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import { selectBusiness } from "@/hooks/use-business";
import { readAcquisition } from "@/lib/acquisition";
import { errorMessage } from "@/lib/errors";
import { BUSINESS_TYPE_DESCRIPTION, BUSINESS_TYPE_LABEL, BUSINESS_TYPES, verticalProfile, type BusinessType } from "@/convex/lib/vertical";
import { cn } from "@/lib/utils";

/** Onboarding: conta real sem negócio cadastra o seu e vira dona. Nada de dado de exemplo. */
export default function NovoNegocioPage() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const me = useQuery(api.tenancy.me, isAuthenticated ? {} : "skip");
  const { signOut } = useAuthActions();

  if (isLoading || (isAuthenticated && me === undefined)) {
    return (
      <div className="text-muted-foreground flex min-h-screen items-center justify-center gap-2 text-sm">
        <Loader2 className="size-4 animate-spin" /> Carregando…
      </div>
    );
  }
  if (!isAuthenticated || !me) return <SignInScreen />;
  if (me.isAnonymous) {
    return (
      <main className="mx-auto max-w-md px-4 py-16 text-sm">
        <h1 className="font-display mb-2 text-2xl">Cadastre-se com seu e-mail</h1>
        <p className="text-muted-foreground mb-5">
          Você está na demo pública. Para cadastrar o seu negócio, saia da demo e entre com seu e-mail.
        </p>
        <Button onClick={() => void signOut()}>Sair da demo</Button>
      </main>
    );
  }
  return <OnboardingForm email={me.email} />;
}

function OnboardingForm({ email }: { email: string | null }) {
  const create = useMutation(api.tenancy.createBusiness);
  const router = useRouter();
  const [businessType, setBusinessType] = useState<BusinessType | null>(null);
  const [form, setForm] = useState({ name: "", city: "", neighborhood: "", niche: "", audience: "", menu: "", tone: "", whatsapp: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const vertical = businessType ? verticalProfile(businessType) : null;
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (!businessType) {
        setError("Escolha o que você vende — isso muda as fontes, os temas e as sugestões dos agentes.");
        setBusy(false);
        return;
      }
      const base = { name: form.name, city: form.city, neighborhood: form.neighborhood, niche: form.niche };
      const id = await create({
        ...base,
        businessType,
        audience: form.audience || undefined,
        menuHighlights: form.menu
          .split(/[,;\n]/)
          .map((item) => item.trim())
          .filter(Boolean),
        tone: form.tone || undefined,
        whatsapp: form.whatsapp || undefined,
        // Aquisição capturada na tela de entrada (sessionStorage, sem PII): o servidor sanitiza de novo.
        acquisition: readAcquisition(),
      });
      selectBusiness(id);
      router.replace("/");
    } catch (e) {
      setError(errorMessage(e, "Não deu para cadastrar agora. Tente de novo."));
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-lg px-4 py-10 sm:py-16">
      <div className="mb-6 flex items-center gap-2">
        <Store className="text-ember size-6" aria-hidden="true" />
        <h1 className="font-display text-3xl tracking-tight">Seu negócio</h1>
      </div>
      <p className="text-muted-foreground mb-6 text-sm">
        {email ? (
          <>
            Logado como <b>{email}</b>.{" "}
          </>
        ) : null}
        Conte o básico. Os agentes usam isso para entender o seu público e o seu jeito de falar — dá para mudar depois em Negócio.
      </p>
      <form onSubmit={submit} className="bg-card flex flex-col gap-4 rounded-2xl border p-5">
        <fieldset>
          <legend className="text-muted-foreground mb-2 text-xs">O que você vende?</legend>
          <div className="grid gap-2" role="radiogroup" aria-label="Tipo de comércio">
            {BUSINESS_TYPES.map((type) => {
              const active = businessType === type;
              return (
                <button
                  key={type}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setBusinessType(type)}
                  className={cn(
                    "flex min-h-14 items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                    active ? "border-ember bg-ember-soft/70" : "hover:border-foreground/30",
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border",
                      active ? "border-ember bg-ember text-white" : "border-stone-300 text-transparent",
                    )}
                    aria-hidden="true"
                  >
                    <Check className="size-3" />
                  </span>
                  <span>
                    <span className="block text-sm font-medium">{BUSINESS_TYPE_LABEL[type]}</span>
                    <span className="text-muted-foreground block text-xs leading-snug">{BUSINESS_TYPE_DESCRIPTION[type]}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-muted-foreground mt-2 text-xs">
            Escolha antes de continuar: isso adapta fontes, temas de reclamação, ordens de serviço e sugestões dos agentes.
          </p>
        </fieldset>
        <Field label="Nome do negócio">
          <Input required maxLength={60} value={form.name} onChange={set("name")} placeholder={vertical?.onboardingNamePlaceholder ?? "Ex.: Loja, studio ou restaurante da Rosa"} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Cidade">
            <Input required maxLength={60} value={form.city} onChange={set("city")} placeholder="Ex.: Curitiba, PR" />
          </Field>
          <Field label="Bairro">
            <Input maxLength={60} value={form.neighborhood} onChange={set("neighborhood")} placeholder="Ex.: Mercês" />
          </Field>
        </div>
        <Field label="Nicho / categoria">
          <Input required maxLength={80} value={form.niche} onChange={set("niche")} placeholder={vertical?.onboardingNichePlaceholder ?? "Ex.: loja de roupas, salão de beleza ou hamburgueria"} />
          <span className="mt-2 flex flex-wrap gap-1.5">
            {(vertical?.nicheExamples ?? []).map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => setForm((f) => ({ ...f, niche: example }))}
                className="hover:border-ember hover:text-ember min-h-8 rounded-full border px-2.5 text-xs"
              >
                {example}
              </button>
            ))}
          </span>
        </Field>
        <Field label={`${vertical?.catalogFieldLabel ?? "Itens em destaque"} (separados por vírgula ou linha)`}>
          <Textarea required maxLength={180} rows={2} value={form.menu} onChange={set("menu")} placeholder={vertical?.catalogPlaceholder ?? "Ex.: produto, serviço ou prato principal"} />
          <span className="text-muted-foreground mt-1 block text-xs">
            É com isso que a IA monta perguntas de visibilidade, posts e respostas. 2 ou 3 itens já bastam.
          </span>
        </Field>
        <Field label="Quem você quer alcançar? (opcional)">
          <Textarea maxLength={180} rows={2} value={form.audience} onChange={set("audience")} placeholder={vertical?.audiencePlaceholder ?? "Ex.: clientes do bairro que compram ou agendam pelo WhatsApp"} />
        </Field>
        <Field label={`${vertical?.whatsappLabel ?? "WhatsApp"} (opcional)`}>
          <Input
            inputMode="tel"
            maxLength={30}
            value={form.whatsapp}
            onChange={set("whatsapp")}
            placeholder="Ex.: 41 99999-0000"
          />
        </Field>
        <Field label="Tom de voz (opcional)">
          <Textarea
            maxLength={200}
            rows={2}
            value={form.tone}
            onChange={set("tone")}
            placeholder="Ex.: descontraído, próximo, sem gírias forçadas"
          />
        </Field>
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <Button type="submit" className="bg-ember hover:bg-ember/90 text-white" disabled={busy} aria-busy={busy}>
          {busy && <Loader2 className="animate-spin" />} Criar meu negócio
        </Button>
      </form>
    </main>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="text-sm">
      <span className="text-muted-foreground mb-1 block text-xs">{label}</span>
      {children}
    </label>
  );
}
