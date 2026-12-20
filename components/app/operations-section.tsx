"use client";

import { useMutation, useQuery } from "convex/react";
import { Loader2, Save } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Campo } from "@/components/app/campo";
import { RoleNote } from "@/components/app/role-note";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useCan } from "@/hooks/use-business";
import { mascaraTelefone, problemaSite, problemaTelefoneLivre } from "@/lib/campos";

type Form = {
  hours: string;
  address: string;
  phone: string;
  site: string;
  exchange: string;
  delivery: string;
  cancellation: string;
};

const PREFIX: Record<keyof Form, string> = {
  hours: "Horário de funcionamento:",
  address: "Endereço:",
  phone: "Telefone:",
  site: "Site oficial:",
  exchange: "Política de troca:",
  delivery: "Política de entrega:",
  cancellation: "Política de cancelamento:",
};

const HOURS_TEXT_RE = /\b(hor[aá]rio|abre|abrimos|aberto|funciona|funcionamos|fecha|fechamos)\b/i;

function valueOf(rows: Doc<"knowledge">[], key: keyof Form): string {
  const prefix = PREFIX[key].toLowerCase();
  const values = rows
    .filter((row) => row.kind === "fato" && row.text.toLowerCase().startsWith(prefix))
    .map((row) => row.text.slice(PREFIX[key].length).trim())
    .filter(Boolean);
  if (values.length || key !== "hours") return values.join("; ");
  // Bases antigas tinham horário solto ("Abre de terça..."). Mostramos no formulário para o dono
  // revisar; ao salvar, o backend arquiva o texto solto e grava o formato canônico.
  return rows
    .filter((row) => row.kind === "fato" && HOURS_TEXT_RE.test(row.text))
    .map((row) => row.text.trim())
    .filter(Boolean)
    .join("; ");
}

function formOf(rows: Doc<"knowledge">[]): Form {
  return {
    hours: valueOf(rows, "hours"),
    address: valueOf(rows, "address"),
    phone: valueOf(rows, "phone"),
    site: valueOf(rows, "site").replace(/^https:\/\//, ""),
    exchange: valueOf(rows, "exchange"),
    delivery: valueOf(rows, "delivery"),
    cancellation: valueOf(rows, "cancellation"),
  };
}

/** Informações operacionais públicas em formato guiado. A base livre continua abaixo para casos especiais. */
export function OperationsSection({ businessId }: { businessId: Id<"businesses"> }) {
  const rows = useQuery(api.knowledge.list, { businessId });
  const initial = useMemo(() => (rows === undefined ? null : formOf(rows)), [rows]);
  return (
    <Section
      title="Informações que o cliente pergunta"
      hint="Horário, endereço, contato e regras. O assistente responde só o que estiver aqui e diz quando não sabe."
    >
      {initial === null ? <Skeleton className="h-44 rounded-xl" /> : <OperationsForm key={businessId} businessId={businessId} initial={initial} />}
    </Section>
  );
}

function OperationsForm({ businessId, initial }: { businessId: Id<"businesses">; initial: Form }) {
  const save = useMutation(api.knowledge.saveOperationalFacts);
  const canEdit = useCan("conhecimento_editar");
  const [form, setForm] = useState<Form>(initial);
  const [saving, setSaving] = useState(false);
  const { falha, falhou, limpar, deuCerto } = useFalha();
  const dirty = useRef<Partial<Record<keyof Form, boolean>>>({});

  // Se o copiloto/Telegram atualizar a base com a tela aberta, campos que o dono não tocou
  // acompanham o valor novo. O campo em edição não é roubado do dono no meio da digitação.
  useEffect(() => {
    setForm((current) => {
      let changed = false;
      const next = { ...current };
      for (const key of Object.keys(initial) as Array<keyof Form>) {
        if (!dirty.current[key] && current[key] !== initial[key]) {
          next[key] = initial[key];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [initial]);

  function set<K extends keyof Form>(key: K, value: string) {
    dirty.current[key] = true;
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    limpar();
    try {
      await save({ businessId, ...form });
      dirty.current = {};
      deuCerto();
      toast.success("Informações salvas. O atendimento passa a usar estas respostas.");
    } catch (error) {
      falhou(error, "Não consegui salvar agora. Tente de novo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Horário de funcionamento" bloco="sm:col-span-2" valor={form.hours} onValor={(v) => set("hours", v)} maxLength={180} placeholder="Ex.: terça a sábado, 11h às 22h" disabled={!canEdit} />
        <Campo rotulo="Endereço" autoComplete="street-address" valor={form.address} onValor={(v) => set("address", v)} maxLength={180} placeholder="Rua, número e bairro" disabled={!canEdit} />
        <Campo rotulo="Telefone de atendimento" inputMode="tel" mascara={mascaraTelefone} problema={form.phone === initial.phone ? undefined : problemaTelefoneLivre} type="tel" autoComplete="tel" valor={form.phone} onValor={(v) => set("phone", v)} maxLength={40} placeholder="(11) 95271-9041" disabled={!canEdit} />
        <Campo rotulo="Site oficial" bloco="sm:col-span-2" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} problema={form.site === initial.site ? undefined : problemaSite} valor={form.site} onValor={(v) => set("site", v)} maxLength={180} placeholder="www.exemplo.com.br" disabled={!canEdit} />
        <Campo rotulo="Troca" valor={form.exchange} onValor={(v) => set("exchange", v)} maxLength={180} placeholder="Ex.: troca em até 7 dias com nota" disabled={!canEdit} />
        <Campo rotulo="Entrega" valor={form.delivery} onValor={(v) => set("delivery", v)} maxLength={180} placeholder="Ex.: entregamos só no centro" disabled={!canEdit} />
        <Campo rotulo="Cancelamento" bloco="sm:col-span-2" valor={form.cancellation} onValor={(v) => set("cancellation", v)} maxLength={180} placeholder="Ex.: sem custo até 2h antes" disabled={!canEdit} />
      </div>
      <AvisoDeErro falha={falha} assunto="salvar as informações do negócio" guardado="O que você escreveu continua aqui." />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={saving || !canEdit} className="max-md:min-h-11">
          {saving ? <Loader2 className="animate-spin" /> : <Save />} Salvar informações
        </Button>
        {!canEdit && <RoleNote cap="conhecimento_editar" />}
      </div>
    </form>
  );
}
