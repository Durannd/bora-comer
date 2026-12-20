"use client";

import { useMutation, useQuery } from "convex/react";
import { Loader2, Pencil, Plus, Save, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Campo } from "@/components/app/campo";
import { Section } from "@/components/app/ui-bits";
import { MediaPicker } from "@/components/studio/media-picker";
import { prepareMedia } from "@/components/studio/prepare-media";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { relativeTime } from "@/lib/agents";
import { useCan } from "@/hooks/use-business";
import { arrumarPreco, precoEmTexto, problemaInteiro, problemaPreco } from "@/lib/campos";
import { errorMessage, UserError } from "@/lib/errors";
import { formatBrl, parseBrlCents } from "@/convex/lib/catalog";
import { cn } from "@/lib/utils";

type CatalogItem = Doc<"catalogItems">;
type Availability = CatalogItem["availability"];

type CatalogForm = {
  name: string;
  kind: "produto" | "servico";
  description: string;
  price: string;
  unit: string;
  availability: Availability;
  stock: string;
  deposit: string;
  duration: string;
  category: string;
  tags: string;
  sortOrder: string;
  featured: boolean;
  imageMediaId?: Id<"media">;
};

const EMPTY_FORM: CatalogForm = {
  name: "",
  kind: "produto",
  description: "",
  price: "",
  unit: "",
  availability: "disponivel",
  stock: "",
  deposit: "",
  duration: "",
  category: "",
  tags: "",
  sortOrder: "",
  featured: false,
};

const AVAILABILITY_LABEL: Record<Availability, string> = {
  disponivel: "Disponível",
  acabou: "Acabou",
  pausado: "Pausado",
};

const AVAILABILITY_CLASS: Record<Availability, string> = {
  disponivel: "border-emerald-200 bg-emerald-50 text-emerald-800",
  acabou: "border-red-200 bg-red-50 text-red-800",
  pausado: "border-amber-200 bg-amber-50 text-amber-900",
};

function actorLabel(actor: string): string {
  if (actor === "dono") return "você";
  if (actor === "copilot") return "copiloto";
  return "pelo sistema após venda";
}

function moneyCents(text: string, label: string): number | undefined {
  if (!text.trim()) return undefined;
  const cents = parseBrlCents(text);
  if (cents === null) throw new UserError(`${label} inválido. Use reais com vírgula, como 25 ou 25,90.`);
  return cents;
}

function integerValue(text: string, label: string): number | undefined {
  const value = text.trim();
  if (!value) return undefined;
  if (!/^\d+$/.test(value)) throw new UserError(`${label} precisa ser um número inteiro.`);
  return Number(value);
}

function optionalNumberInput(value: number | undefined): string {
  return value === undefined ? "" : String(value);
}

function formOf(item: CatalogItem): CatalogForm {
  return {
    name: item.name,
    kind: item.kind,
    description: item.description ?? "",
    price: precoEmTexto(item.priceCents),
    unit: item.unit ?? "",
    availability: item.availability,
    stock: optionalNumberInput(item.stockQuantity),
    deposit: precoEmTexto(item.depositCents),
    duration: optionalNumberInput(item.durationMinutes),
    category: item.category ?? "",
    tags: (item.tags ?? []).join(", "),
    sortOrder: optionalNumberInput(item.sortOrder),
    featured: item.featured === true,
    imageMediaId: item.imageMediaId,
  };
}


/** Foto do item sem mandar o dono sair do cadastro: sube para a biblioteca e já seleciona o arquivo. */
function CatalogImagePicker({
  businessId,
  media,
  selected,
  onPick,
}: {
  businessId: Id<"businesses">;
  media: ReturnType<typeof useQuery<typeof api.media.list>>;
  selected?: Id<"media">;
  onPick: (id: Id<"media"> | undefined) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  const createMedia = useMutation(api.media.create);
  const canUpload = useCan("midia_enviar");
  const [uploading, setUploading] = useState(false);

  async function upload(file: File | undefined) {
    if (!file || uploading) return;
    setUploading(true);
    try {
      const prepared = await prepareMedia(file);
      const uploadUrl = await generateUploadUrl();
      const response = await fetch(uploadUrl, { method: "POST", headers: { "Content-Type": prepared.type }, body: prepared.blob });
      if (!response.ok) throw new UserError("O envio caiu no meio. Confira a internet e tente de novo.");
      const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
      const mediaId = await createMedia({ businessId, storageId, filename: prepared.name, contentType: prepared.type });
      onPick(mediaId);
      toast.success("Foto enviada e selecionada para este item.");
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível enviar a foto agora."));
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        aria-label="Enviar foto do item"
        onChange={(event) => void upload(event.target.files?.[0])}
      />
      <Button type="button" variant="outline" className="bg-white max-md:min-h-11" disabled={!canUpload || uploading} onClick={() => input.current?.click()}>
        {uploading ? <Loader2 className="animate-spin" /> : <Upload />} {uploading ? "Enviando foto…" : "Enviar foto agora"}
      </Button>
      {!canUpload && <p className="text-muted-foreground text-xs">Seu papel não pode enviar fotos; peça ao dono ou escolha uma já enviada.</p>}
      <MediaPicker media={media} selected={selected} onlyImages title="Ou escolha uma foto que já está na biblioteca" onPick={(picked) => onPick(picked._id)} />
    </div>
  );
}

export function OwnerCatalog({ businessId }: { businessId: Id<"businesses"> }) {
  const items = useQuery(api.catalog.list, { businessId });
  const events = useQuery(api.catalog.events, { businessId, limit: 6 });
  const media = useQuery(api.media.list, { businessId });
  const upsert = useMutation(api.catalog.upsert);
  const setActive = useMutation(api.catalog.setActive);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<Id<"catalogItems"> | null>(null);
  const [form, setForm] = useState<CatalogForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const { falha, falhou, limpar, deuCerto } = useFalha();
  const [togglingId, setTogglingId] = useState<Id<"catalogItems"> | null>(null);

  const editingItem = editingId ? items?.find((item) => item._id === editingId) : undefined;

  function set<K extends keyof CatalogForm>(key: K, value: CatalogForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function startCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
  }

  function startEdit(item: CatalogItem) {
    setEditingId(item._id);
    setForm(formOf(item));
    setFormOpen(true);
  }

  function closeForm() {
    deuCerto();
    setFormOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    limpar();
    try {
      const optional = <T,>(value: T | undefined): T | null | undefined => (editingId ? (value ?? null) : value);
      const result = await upsert({
        businessId,
        ...(editingId ? { itemId: editingId } : {}),
        name: form.name,
        kind: form.kind,
        description: optional(form.description.trim() || undefined),
        priceCents: optional(moneyCents(form.price, "Preço")),
        unit: optional(form.unit.trim() || undefined),
        availability: form.availability,
        stockQuantity: optional(integerValue(form.stock, "Estoque")),
        depositCents: optional(moneyCents(form.deposit, "Sinal")),
        durationMinutes: optional(integerValue(form.duration, "Duração")),
        category: optional(form.category.trim() || undefined),
        tags: form.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
        sortOrder: optional(integerValue(form.sortOrder, "Ordem")),
        featured: form.featured,
        imageMediaId: optional(form.imageMediaId),
        active: editingItem?.active ?? true,
      });
      toast.success(result.created ? "Item criado no catálogo." : "Item atualizado no catálogo.");
      closeForm();
    } catch (error) {
      falhou(error, "Não consegui salvar o item agora. Tente de novo.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(item: CatalogItem, active: boolean) {
    setTogglingId(item._id);
    try {
      await setActive({ itemId: item._id, active });
      toast.success(active ? `${item.name} voltou para o catálogo.` : `${item.name} saiu da vitrine.`);
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível mudar a visibilidade agora."));
    } finally {
      setTogglingId(null);
    }
  }

  const activeCount = items?.filter((item) => item.active).length ?? 0;

  return (
    <Section
      title="Catálogo vivo"
      hint="O que a loja e o assistente podem vender agora. Item parado não vira promessa para o cliente."
      action={
        <Button size="sm" className="bg-ember hover:bg-ember/90 text-white" onClick={formOpen ? closeForm : startCreate}>
          {formOpen ? <X /> : <Plus />} {formOpen ? "Fechar" : "Novo item"}
        </Button>
      }
    >
      <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-sm text-amber-950">
        Fale no <Link href="/copiloto" className="touch-hit font-medium underline underline-offset-2">copiloto</Link>: “o bolo acabou” ou
        “corte subiu para 45”. Você confirma antes de salvar.
      </p>

      {formOpen && (
        <form className="mb-5 rounded-2xl border border-ember/30 bg-ember-soft/25 p-4" onSubmit={(event) => void submit(event)}>
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h3 className="font-medium">{editingId ? "Editar item" : "Novo item"}</h3>
              <p className="text-muted-foreground text-xs">Preço e sinal são digitados em reais; o sistema salva o valor exato.</p>
            </div>
            <Button type="button" size="sm" variant="ghost" onClick={closeForm}>
              <X /> Cancelar
            </Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Nome" wide>
              <Input value={form.name} onChange={(event) => set("name", event.target.value)} required maxLength={90} placeholder="Bolo de cenoura" />
            </Field>
            <Field label="Tipo">
              <NativeSelect value={form.kind} onChange={(event) => set("kind", event.target.value as CatalogForm["kind"])}>
                <NativeSelectOption value="produto">Produto</NativeSelectOption>
                <NativeSelectOption value="servico">Serviço</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Campo rotulo="Preço (R$)" ajuda="Sem preço, o item aparece mas não pode ser vendido online." inputMode="decimal" placeholder="25,90" arrumar={arrumarPreco} problema={problemaPreco} valor={form.price} onValor={(v) => set("price", v)} />
            <Field label="Descrição" wide>
              <Textarea
                value={form.description}
                onChange={(event) => set("description", event.target.value)}
                rows={2}
                maxLength={320}
                placeholder="O que vem, tamanho, como retirar ou agendar"
              />
            </Field>
          </div>

          <details className="mt-4 rounded-xl border bg-white/70 p-3">
            <summary className="min-h-11 cursor-pointer text-sm font-medium sm:min-h-8">Opções de venda (opcional)</summary>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Disponibilidade">
                <NativeSelect value={form.availability} onChange={(event) => set("availability", event.target.value as Availability)}>
                  <NativeSelectOption value="disponivel">Disponível</NativeSelectOption>
                  <NativeSelectOption value="acabou">Acabou</NativeSelectOption>
                  <NativeSelectOption value="pausado">Pausado</NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field label="Unidade">
                <Input value={form.unit} onChange={(event) => set("unit", event.target.value)} maxLength={24} placeholder="unidade, fatia, sessão" />
              </Field>
              <Campo rotulo="Estoque" inputMode="numeric" placeholder="12" problema={problemaInteiro} valor={form.stock} onValor={(v) => set("stock", v)} />
              <Campo rotulo="Sinal (R$)" ajuda="O cliente paga só esta parte agora; o restante você combina com ele." inputMode="decimal" placeholder="10,00" arrumar={arrumarPreco} problema={problemaPreco} valor={form.deposit} onValor={(v) => set("deposit", v)} />
              <Campo rotulo="Duração em minutos" ajuda="Só para serviços com horário, como corte ou sessão." inputMode="numeric" placeholder="60" problema={problemaInteiro} valor={form.duration} onValor={(v) => set("duration", v)} />
            </div>
          </details>

          <details className="mt-4 rounded-xl border bg-white/70 p-3">
            <summary className="min-h-11 cursor-pointer text-sm font-medium sm:min-h-8">Foto e aparência (opcional)</summary>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="sm:col-span-2 lg:col-span-3">
                <CatalogImagePicker businessId={businessId} media={media} selected={form.imageMediaId} onPick={(id) => set("imageMediaId", id)} />
                {form.imageMediaId && (
                  <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => set("imageMediaId", undefined)}>
                    Remover foto deste item
                  </Button>
                )}
              </div>
              <Field label="Categoria">
                <Input value={form.category} onChange={(event) => set("category", event.target.value)} maxLength={60} placeholder="Lanches, sobremesas, serviços" />
              </Field>
              <Field label="Etiquetas">
                <Input value={form.tags} onChange={(event) => set("tags", event.target.value)} maxLength={120} placeholder="da casa, vegetariano" />
              </Field>
              <Campo rotulo="Ordem" inputMode="numeric" placeholder="1 aparece antes" problema={problemaInteiro} valor={form.sortOrder} onValor={(v) => set("sortOrder", v)} />
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={form.featured} onChange={(event) => set("featured", event.target.checked)} className="accent-ember size-4" />
                Destacar este item
              </label>
            </div>
          </details>
          <AvisoDeErro falha={falha} assunto="salvar um produto" guardado="O que você preencheu continua aqui." className="mt-4" />
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="submit" className="bg-ember hover:bg-ember/90 text-white max-md:min-h-11" disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />} Salvar item
            </Button>
            <Button type="button" variant="outline" disabled={saving} onClick={closeForm}>
              Cancelar
            </Button>
          </div>
        </form>
      )}

      {items === undefined ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-48 rounded-2xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed p-5 text-center">
          <p className="font-medium">Catálogo vazio</p>
          <p className="text-muted-foreground mx-auto mt-1 max-w-md text-sm">
            Cadastre um produto ou serviço com preço para a loja poder vender. Você também pode pedir ao copiloto para criar e confirmar lá.
          </p>
          <Button className="bg-ember hover:bg-ember/90 mt-4 text-white" onClick={startCreate}>
            <Plus /> Cadastrar primeiro item
          </Button>
        </div>
      ) : (
        <>
          <p className="text-muted-foreground mb-3 text-sm">
            {activeCount} de {items.length} {items.length === 1 ? "item aparece" : "itens aparecem"} na vitrine.
          </p>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {items.map((item) => (
              <CatalogCard
                key={item._id}
                item={item}
                busy={togglingId === item._id}
                onEdit={() => startEdit(item)}
                onToggle={(active) => void toggleActive(item, active)}
              />
            ))}
          </div>
        </>
      )}

      <div className="mt-6 border-t pt-4">
        <h3 className="font-medium">Alterações recentes do catálogo</h3>
        <p className="text-muted-foreground text-xs">O que você informou, confirmou no copiloto ou foi ajustado automaticamente depois de uma venda.</p>
        {events === undefined ? (
          <Skeleton className="mt-3 h-20 rounded-xl" />
        ) : events.length === 0 ? (
          <p className="text-muted-foreground mt-3 rounded-xl border border-dashed p-3 text-sm">Nenhuma alteração registrada ainda.</p>
        ) : (
          <ol className="mt-3 space-y-2">
            {events.map((event) => (
              <li key={event._id} className="rounded-xl border bg-stone-50/70 p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{event.itemName ?? "Catálogo"}</span>
                  <span className="text-muted-foreground text-xs">{relativeTime(event.createdAt)} · {actorLabel(event.actor)}</span>
                </div>
                <p className="text-muted-foreground mt-1 break-words">{event.text}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Section>
  );
}

function CatalogCard({ item, busy, onEdit, onToggle }: { item: CatalogItem; busy: boolean; onEdit: () => void; onToggle: (active: boolean) => void }) {
  const sellableNow = item.active && item.availability === "disponivel";
  return (
    <article
      className={cn(
        "flex min-w-0 flex-col rounded-2xl border p-4",
        sellableNow ? "bg-card" : "border-dashed bg-stone-50/80 text-stone-700",
        !item.active && "opacity-75",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg leading-tight break-words">{item.name}</h3>
          <p className="text-muted-foreground mt-0.5 text-xs">
            {item.kind === "produto" ? "Produto" : "Serviço"} · atualizado {relativeTime(item.updatedAt)}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Badge variant="outline" className={AVAILABILITY_CLASS[item.availability]}>
            {AVAILABILITY_LABEL[item.availability]}
          </Badge>
          {!item.active && (
            <Badge variant="outline" className="border-stone-200 bg-stone-100 text-stone-700">
              Oculto
            </Badge>
          )}
        </div>
      </div>

      {item.description && <p className="text-muted-foreground mt-3 text-sm break-words">{item.description}</p>}

      <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        <div>
          <dt className="text-muted-foreground text-xs">Preço</dt>
          <dd className={cn("font-medium", item.priceCents === undefined && "text-amber-800")}>
            {item.priceCents === undefined ? "Sem preço" : formatBrl(item.priceCents)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">Unidade</dt>
          <dd>{item.unit ?? "não informada"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">Estoque</dt>
          <dd>{item.stockQuantity === undefined ? "não informado" : item.stockQuantity}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">Sinal</dt>
          <dd>{item.depositCents === undefined ? "sem sinal" : formatBrl(item.depositCents)}</dd>
        </div>
        {item.durationMinutes !== undefined && (
          <div>
            <dt className="text-muted-foreground text-xs">Duração</dt>
            <dd>{item.durationMinutes} min</dd>
          </div>
        )}
      </dl>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3">
        <Button size="sm" variant="outline" onClick={onEdit}>
          <Pencil /> Editar
        </Button>
        <div className="ml-auto flex items-center gap-2">
          {busy && <Loader2 className="text-muted-foreground size-4 animate-spin" aria-hidden="true" />}
          <span className="text-muted-foreground text-xs">{item.active ? "Na vitrine" : "Fora da vitrine"}</span>
          <Switch
            checked={item.active}
            disabled={busy}
            onCheckedChange={onToggle}
            aria-label={item.active ? `Tirar ${item.name} da vitrine` : `Colocar ${item.name} na vitrine`}
          />
        </div>
      </div>
    </article>
  );
}

function Field({ label, wide, hint, children }: { label: string; wide?: boolean; hint?: string; children: ReactNode }) {
  return (
    <label className={wide ? "block min-w-0 sm:col-span-2 lg:col-span-3" : "block min-w-0"}>
      <span className="mb-1 block text-sm">{label}</span>
      <span className="block w-full [&>div]:w-full">{children}</span>
      {hint && <span className="text-muted-foreground mt-1 block text-sm">{hint}</span>}
    </label>
  );
}
