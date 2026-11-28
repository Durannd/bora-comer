"use client";

import { useMutation, useQuery } from "convex/react";
import { Loader2, MessageCircle, Trash2, UserPlus, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { ASSIGNABLE_ROLES, CAPABILITY_LABEL, ROLE_CAPABILITIES, ROLE_INFO, type Role } from "@/convex/lib/permissions";
import { errorMessage } from "@/lib/errors";

export default function EquipePage() {
  return (
    <AppShell
      title="Equipe"
      subtitle="Quem trabalha no negócio, o que cada pessoa pode fazer e o WhatsApp de cada uma para conversar com o copiloto."
    >
      {(business) => <Team business={business} />}
    </AppShell>
  );
}

const formatPhone = (p: string | null) =>
  !p || p === "cadastrado" ? p : p.replace(/^55(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3");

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
  const [phone, setPhoneDraft] = useState(member.phone && member.phone !== "cadastrado" ? (formatPhone(member.phone) ?? "") : "");
  const [busy, setBusy] = useState(false);
  const editablePhone = member.self || canManage;
  const editableRole = canManage && member.role !== "dono";

  async function run(task: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await task();
      toast.success(ok);
    } catch (e) {
      toast.error(errorMessage(e));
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
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => setPhone({ businessId, membershipId: member.membershipId, phone }), phone ? "WhatsApp salvo" : "WhatsApp removido");
          }}
        >
          <MessageCircle className="text-basil size-4" aria-hidden="true" />
          <Input
            aria-label="WhatsApp"
            inputMode="tel"
            placeholder="(41) 99999-0000"
            value={phone}
            onChange={(e) => setPhoneDraft(e.target.value)}
            className="h-9 w-40"
          />
          <Button type="submit" size="sm" variant="outline" disabled={busy}>
            Salvar
          </Button>
        </form>
      ) : (
        member.phone && (
          <span className="text-muted-foreground flex items-center gap-1 text-xs">
            <MessageCircle className="size-3.5" /> WhatsApp {member.phone === "cadastrado" ? "cadastrado" : formatPhone(member.phone)}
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

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await invite({ businessId, email, role, phone: phone || undefined });
      toast.success(
        res.status === "convidado"
          ? "Convite criado. A pessoa entra pelo link mágico com esse e-mail."
          : res.status === "adicionado"
            ? "Pessoa adicionada à equipe."
            : "Papel atualizado.",
      );
      setEmail("");
      setPhone("");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Convidar" hint="Quem entrar com este e-mail já cai no negócio, com o papel escolhido.">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-[1fr_180px]">
        <label className="text-sm">
          <span className="text-muted-foreground mb-1 block text-xs">E-mail</span>
          <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="pessoa@email.com" />
        </label>
        <label className="text-sm">
          <span className="text-muted-foreground mb-1 block text-xs">Papel</span>
          <NativeSelect value={role} onChange={(e) => setRole(e.target.value as Role)} className="w-full">
            {ASSIGNABLE_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_INFO[r].label}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="text-sm">
          <span className="text-muted-foreground mb-1 block text-xs">WhatsApp (opcional)</span>
          <Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(41) 99999-0000" />
        </label>
        <div className="flex items-end">
          <Button type="submit" className="w-full" disabled={busy || !email.trim()}>
            {busy ? <Loader2 className="animate-spin" /> : <UserPlus />} Convidar
          </Button>
        </div>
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
