"use client";

import { useMutation, useQuery } from "convex/react";
import { Loader2, MessageCircle, Trash2, UserPlus, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Campo } from "@/components/app/campo";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { ASSIGNABLE_ROLES, CAPABILITY_LABEL, ROLE_CAPABILITIES, ROLE_INFO, type Role } from "@/convex/lib/permissions";
import { mascaraTelefone, mostrarTelefone, problemaEmail, problemaTelefone } from "@/lib/campos";
import { errorMessage } from "@/lib/errors";

export function EquipePage() {
  return (
    <AppShell
      title="Equipe"
      subtitle="Quem trabalha com você, o que cada pessoa pode fazer e o WhatsApp de cada uma."
    >
      {(business) => <Team business={business} />}
    </AppShell>
  );
}

function Team({ business }: { business: Doc<"businesses"> }) {
  const data = useQuery(api.team.list, { businessId: business._id });
  if (data === undefined) return <Skeleton className="h-64 w-full rounded-2xl" />;
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        <Section title="Pessoas" hint={`${data.members.length} no ${business.name}`}>
          <ul className="divide-y rounded-xl border">
            {data.members.map((m) => (
              <MemberRow key={m.membershipId} member={m} businessId={business._id} canManage={data.canManage} />
            ))}
          </ul>
        </Section>
        {data.canManage && !business.isDemo && <InviteForm businessId={business._id} invites={data.invites} />}
        {business.isDemo && (
          <p className="text-muted-foreground rounded-xl border border-dashed p-4 text-sm">
            Na demo a equipe é fixa. No seu negócio, o dono convida pessoas por e-mail e escolhe o papel de cada uma.
          </p>
        )}
      </div>
      <RolesGuide />
    </div>
  );
}

type Member = {
  membershipId: Id<"memberships">;
  role: Role;
  self: boolean;
  name: string | null;
  email: string | null;
  phone: string | null;
};

function MemberRow({ member, businessId, canManage }: { member: Member; businessId: Id<"businesses">; canManage: boolean }) {
  const setRole = useMutation(api.team.setRole);
  const remove = useMutation(api.team.remove);
  const setPhone = useMutation(api.team.setPhone);
  const salvo = member.phone && member.phone !== "cadastrado" ? mostrarTelefone(member.phone) : "";
  const [phone, setPhoneDraft] = useState(salvo);
  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar, deuCerto } = useFalha();
  const editablePhone = member.self || canManage;
  const editableRole = canManage && member.role !== "dono";

  async function run(task: () => Promise<unknown>, ok: string) {
    setBusy(true);
    limpar();
    try {
      await task();
      deuCerto();
      toast.success(ok);
    } catch (e) {
      falhou(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-3 p-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {member.name ?? member.email ?? "Membro"} {member.self && <span className="text-muted-foreground text-xs">(você)</span>}
        </p>
        {member.email && member.name && <p className="text-muted-foreground truncate text-xs">{member.email}</p>}
      </div>
      {editableRole ? (
        <NativeSelect
          aria-label="Papel"
          value={member.role}
          disabled={busy}
          onChange={(e) =>
            run(() => setRole({ businessId, membershipId: member.membershipId, role: e.target.value as Role }), "Papel atualizado")
          }
        >
          {ASSIGNABLE_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_INFO[r].label}
            </option>
          ))}
        </NativeSelect>
      ) : (
        <span className="bg-muted rounded-full px-2.5 py-1 text-xs font-medium">{ROLE_INFO[member.role].label}</span>
      )}
      {editablePhone ? (
        <form
          className="flex items-start gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => setPhone({ businessId, membershipId: member.membershipId, phone }), phone ? "WhatsApp salvo" : "WhatsApp removido");
          }}
        >
          <Campo
            rotulo="WhatsApp"
            type="tel"
            autoComplete="off"
            placeholder="(11) 95271-9041"
            mascara={mascaraTelefone}
            problema={phone === salvo ? undefined : problemaTelefone}
            valor={phone}
            onValor={setPhoneDraft}
            bloco="w-48"
          />
          <Button type="submit" variant="outline" className="mt-6 h-11" disabled={busy}>
            Salvar
          </Button>
        </form>
      ) : (
        member.phone && (
          <span className="text-muted-foreground flex items-center gap-1 text-xs">
            <MessageCircle className="size-3.5" /> WhatsApp {member.phone === "cadastrado" ? "cadastrado" : mostrarTelefone(member.phone)}
          </span>
        )
      )}
      {editableRole && (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Remover da equipe"
          disabled={busy}
          onClick={() => run(() => remove({ businessId, membershipId: member.membershipId }), "Pessoa removida")}
        >
          <Trash2 />
        </Button>
      )}
      <AvisoDeErro falha={falha} assunto="cuidar da equipe" className="w-full" />
    </li>
  );
}

function InviteForm({
  businessId,
  invites,
}: {
  businessId: Id<"businesses">;
  invites: Array<{ inviteId: Id<"invites">; email: string; role: Role; phone: string | null }>;
}) {
  const invite = useMutation(api.team.invite);
  const cancel = useMutation(api.team.cancelInvite);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("marketing");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar, deuCerto } = useFalha();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    limpar();
    try {
      const res = await invite({ businessId, email, role, phone: phone || undefined });
      toast.success(
        res.status === "convidado"
          ? "Convite criado. A pessoa entra pelo link mágico com esse e-mail."
          : res.status === "adicionado"
            ? "Pessoa adicionada à equipe."
            : "Papel atualizado.",
      );
      deuCerto();
      setEmail("");
      setPhone("");
    } catch (err) {
      falhou(err, "Não consegui convidar agora. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Convidar" hint="Quem entrar com este e-mail já cai no negócio, com o papel escolhido.">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_180px]">
        <Campo rotulo="E-mail" type="email" inputMode="email" autoComplete="off" required problema={problemaEmail} valor={email} onValor={setEmail} placeholder="pessoa@email.com" />
        <label className="text-sm">
          <span className="mb-1 block">Papel</span>
          <NativeSelect value={role} onChange={(e) => setRole(e.target.value as Role)} className="w-full">
            {ASSIGNABLE_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_INFO[r].label}
              </option>
            ))}
          </NativeSelect>
        </label>
        <Campo rotulo="WhatsApp (opcional)" type="tel" autoComplete="off" mascara={mascaraTelefone} problema={problemaTelefone} valor={phone} onValor={setPhone} placeholder="(11) 95271-9041" />
        <div className="flex items-start pt-6">
          <Button type="submit" className="h-11 w-full" disabled={busy || !email.trim()}>
            {busy ? <Loader2 className="animate-spin" /> : <UserPlus />} Convidar
          </Button>
        </div>
        <AvisoDeErro falha={falha} assunto="convidar uma pessoa" guardado="O que você preencheu continua aqui." className="sm:col-span-2" />
        <p className="text-muted-foreground text-xs sm:col-span-2">{ROLE_INFO[role].description}</p>
      </form>
      {invites.length > 0 && (
        <ul className="mt-4 space-y-1.5 text-sm">
          {invites.map((i) => (
            <li key={i.inviteId} className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2">
              <span className="min-w-0 flex-1 truncate">
                {i.email} · {ROLE_INFO[i.role].label} <span className="text-muted-foreground text-xs">(aguardando o primeiro acesso)</span>
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Cancelar convite de ${i.email}`}
                onClick={() => cancel({ businessId, inviteId: i.inviteId }).catch((e) => toast.error(errorMessage(e)))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function RolesGuide() {
  return (
    <aside className="space-y-3">
      <h2 className="font-display text-lg">O que cada papel faz</h2>
      {(["dono", ...ASSIGNABLE_ROLES] as Role[]).map((r) => (
        <details key={r} className="bg-card rounded-xl border p-3 text-sm">
          <summary className="cursor-pointer font-medium">{ROLE_INFO[r].label}</summary>
          <p className="text-muted-foreground mt-1">{ROLE_INFO[r].description}</p>
          <ul className="mt-2 list-disc pl-4 text-xs">
            {[...ROLE_CAPABILITIES[r]].map((c) => (
              <li key={c}>{CAPABILITY_LABEL[c]}</li>
            ))}
          </ul>
        </details>
      ))}
    </aside>
  );
}
