"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { Loader2, Store } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { AuthRecovery } from "@/components/app/auth-boot";
import { SignInScreen } from "@/components/app/sign-in-screen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DetailsStep } from "@/components/app/onboarding-details";
import { ProfileTalk, type SavePayload } from "@/components/app/profile-talk";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { NICHE_SUGGESTIONS } from "@/convex/lib/niche";
import type { ProfileState } from "@/convex/lib/onboardingProfile";
import { useAuthBoot } from "@/hooks/use-auth-boot";
import { selectBusiness } from "@/hooks/use-business";
import { readAcquisition } from "@/lib/acquisition";
import { errorMessage } from "@/lib/errors";

/** Onboarding: conta real sem negócio cadastra o seu e vira dona. Nada de dado de exemplo. */
export default function NovoNegocioPage() {
  const boot = useAuthBoot();
  const me = useQuery(api.tenancy.me, boot.isAuthenticated ? {} : "skip");
  const { signOut } = useAuthActions();

  if (boot.needsRecovery) return <AuthRecovery websocketConnected={boot.connection.isWebSocketConnected} />;
  if (boot.isLoading || boot.holdForSession || (boot.isAuthenticated && me === undefined)) {
    return (
      <div className="text-muted-foreground flex min-h-screen items-center justify-center gap-2 text-sm">
        <Loader2 className="size-4 animate-spin" /> Carregando…
      </div>
    );
  }
  if (!boot.isAuthenticated || !me) return <SignInScreen />;
  if (me.isDemo) {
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
  return <Onboarding email={me.email} />;
}

/**
 * O2: cadastro conversado primeiro (fala livre + links + perguntas). Se a IA falhar ou o dono preferir,
 * o formulário de sempre (2 passos) continua aqui.
 */
function Onboarding({ email }: { email: string | null }) {
  const router = useRouter();
  const [form, setForm] = useState<ProfileState | null>(null);
  const create = useMutation(api.tenancy.createBusiness);
  const saveProfile = useMutation(api.onboarding.saveProfile);
  if (form) return <OnboardingForm email={email} initial={form} />;

  const onSave = async ({ state, placeId, mapsUrl, pending, rejectedPlaceIds }: SavePayload) => {
    const p = state.profile;
    const businessId = await create({
      name: p.name,
      city: p.city,
      neighborhood: p.neighborhood,
      niche: p.niche,
      ...(p.tone.trim() ? { tone: p.tone } : {}),
      // Público "a confirmar" (palpite) não vai para o negócio: fica guardado até o dono confirmar.
      ...(p.audience.trim() && !pending.includes("audience") ? { audience: p.audience } : {}),
      // Aquisição capturada na tela de entrada (sessionStorage, sem PII): o servidor sanitiza de novo.
      acquisition: readAcquisition(),
    });
    selectBusiness(businessId);
    try {
      await saveProfile({
        businessId,
        profile: p,
        pending,
        rejectedPlaceIds,
        ...(placeId ? { placeId } : {}),
        ...(mapsUrl ? { mapsUrl } : {}),
      });
    } catch (e) {
      // O negócio já existe: segue para a Hoje e o resto se ajusta em Ajustes.
      toast.error(errorMessage(e, "Criamos o negócio, mas parte do perfil não foi salva. Confira em Ajustes."));
    }
    router.replace("/");
  };

  return <ProfileTalk mode="novo" onSave={onSave} onFallback={(card) => setForm(card)} />;
}

function OnboardingForm({ email, initial }: { email: string | null; initial?: ProfileState }) {
  const create = useMutation(api.tenancy.createBusiness);
  const [created, setCreated] = useState<Id<"businesses"> | null>(null);
  // O que a conversa já montou vem junto (limite do dia ou falha da IA não apagam o cartão: QA O-11).
  const [form, setForm] = useState(() => {
    const p = initial?.profile;
    return { name: p?.name ?? "", city: p?.city ?? "", neighborhood: p?.neighborhood ?? "", niche: p?.niche ?? "", tone: p?.tone ?? "" };
  });
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const id = await create({ ...form, tone: form.tone || undefined, acquisition: readAcquisition() });
      selectBusiness(id);
      // Negócio criado: o segundo passo (Google, horário, ofertas) é todo opcional.
      setCreated(id);
    } catch (e) {
      setError(errorMessage(e, "Não deu para cadastrar agora. Tente de novo."));
      busyRef.current = false;
      setBusy(false);
    }
  };

  if (created) return <DetailsStep businessId={created} name={form.name.trim()} initial={initial ? { hours: initial.profile.hours, offers: initial.profile.offers } : undefined} />;

  return (
    <main className="mx-auto max-w-lg px-4 py-10 sm:py-16">
      <p className="text-muted-foreground mb-2 text-xs font-medium">Passo 1 de 2</p>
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
        Conte o básico. Os agentes usam isso para entender o seu público e o seu jeito de falar. Dá para mudar depois em Ajustes.
      </p>
      <form onSubmit={submit} className="bg-card flex flex-col gap-4 rounded-2xl border p-5">
        <Field label="Nome do negócio">
          <Input className="max-md:h-11" required maxLength={60} value={form.name} onChange={set("name")} placeholder="Ex.: Ateliê da Rosa" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Cidade">
            <Input className="max-md:h-11" required maxLength={60} value={form.city} onChange={set("city")} placeholder="Ex.: Curitiba, PR" />
          </Field>
          <Field label="Bairro">
            <Input className="max-md:h-11" maxLength={60} value={form.neighborhood} onChange={set("neighborhood")} placeholder="Ex.: Mercês" />
          </Field>
        </div>
        <Field label="Tipo de negócio (qualquer comércio local)">
          <Input
            className="max-md:h-11"
            required
            maxLength={80}
            value={form.niche}
            onChange={set("niche")}
            list="niche-suggestions"
            placeholder="Ex.: padaria, salão de beleza, pet shop, oficina"
          />
          <datalist id="niche-suggestions">
            {NICHE_SUGGESTIONS.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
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
        <Button type="submit" className="bg-ember hover:bg-ember/90 h-11 text-white" disabled={busy} aria-busy={busy}>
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
