"use client";

import { useMutation, useQuery } from "convex/react";
import { Check, ExternalLink, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { RoleNote } from "@/components/app/role-note";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { DEFAULT_BRAND_COLORS } from "@/convex/lib/contracts/brand";
import { useCan } from "@/hooks/use-business";
import type { StorefrontMotion, StorefrontTemplate } from "@/convex/lib/storefront";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

const TEMPLATES: Array<{ id: StorefrontTemplate; name: string; hint: string }> = [
  { id: "balcao", name: "Balcão", hint: "Direto e rápido. Bom para lanches, retirada e pedido sem rodeio." },
  { id: "editorial", name: "Editorial", hint: "Calmo e elegante. Bom para menu, serviços e texto com cuidado." },
  { id: "vitrine", name: "Vitrine viva", hint: "Visual e marcante. Bom para fotos, promoções e marca forte." },
];

const MOTIONS: Array<{ id: StorefrontMotion; name: string; hint: string }> = [
  { id: "minimo", name: "Mínimo", hint: "Quase parado" },
  { id: "suave", name: "Suave", hint: "Discreto" },
  { id: "expressivo", name: "Vivo", hint: "Mais movimento" },
];

function MiniTemplate({ template, colors }: { template: StorefrontTemplate; colors: typeof DEFAULT_BRAND_COLORS }) {
  const primary = colors.primary;
  const accent = colors.accent ?? colors.secondary ?? primary;
  const paper = colors.background ?? "#FBF7F0";
  const ink = colors.text ?? "#1F1A17";
  if (template === "editorial") {
    return (
      <div className="h-28 rounded-xl border bg-white p-3" style={{ color: ink }} aria-hidden="true">
        <div className="mx-auto h-2 w-16 rounded-full" style={{ background: primary }} />
        <div className="mt-4 space-y-3">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center gap-2">
              <div className="h-1.5 w-16 rounded-full bg-stone-300" />
              <div className="h-px flex-1 border-b border-dotted border-stone-300" />
              <div className="h-1.5 w-8 rounded-full" style={{ background: accent }} />
            </div>
          ))}
        </div>
        <div className="mt-4 h-7 rounded-full border" style={{ borderColor: primary }} />
      </div>
    );
  }
  if (template === "vitrine") {
    return (
      <div className="h-28 overflow-hidden rounded-xl border bg-stone-950 p-3 text-white" aria-hidden="true">
        <div className="h-2 w-12 rounded-full" style={{ background: accent }} />
        <div className="mt-2 h-5 w-24 rounded-md bg-white/90" />
        <div className="mt-4 flex gap-2">
          <div className="h-14 flex-1 rounded-xl" style={{ background: `linear-gradient(135deg, ${primary}, ${accent})` }} />
          <div className="flex w-16 flex-col gap-2">
            <div className="h-6 rounded-lg bg-white/15" />
            <div className="h-6 rounded-lg bg-white/15" />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="h-28 rounded-xl border p-3" style={{ background: paper }} aria-hidden="true">
      <div className="flex items-center gap-2">
        <div className="size-6 rounded-full" style={{ background: primary }} />
        <div className="h-2 w-20 rounded-full" style={{ background: ink }} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="rounded-lg border bg-white/80 p-2">
            <div className="h-1.5 w-10 rounded-full bg-stone-300" />
            <div className="mt-2 h-2 w-8 rounded-full" style={{ background: row === 0 ? accent : primary }} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Escolha visual da vitrine pública. Cores, fontes e logo continuam centralizados na Identidade da Casa. */
export function StorefrontAppearance({ businessId }: { businessId: Id<"businesses"> }) {
  const router = useRouter();
  const settings = useQuery(api.close.settings, { businessId });
  const brand = useQuery(api.brand.get, { businessId });
  const saveTheme = useMutation(api.close.saveStoreTheme);
  const createPreview = useMutation(api.close.createStorePreviewLink);
  const canEdit = useCan("catalogo_editar");
  const [saving, setSaving] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);

  if (settings === undefined || brand === undefined) {
    return (
      <Section title="Aparência da vitrine" hint="Escolha o formato e o movimento da página pública.">
        <Skeleton className="h-56 rounded-xl" />
      </Section>
    );
  }

  const theme = settings.store.theme;
  const storeSlug = settings.store.slug;
  const colors = { ...DEFAULT_BRAND_COLORS, ...(brand?.kit?.colors ?? {}) };

  async function choose(part: { template?: StorefrontTemplate; motion?: StorefrontMotion }) {
    const template = part.template ?? theme.template;
    const motion = part.motion ?? theme.motion;
    const key = `${template}:${motion}`;
    setSaving(key);
    try {
      await saveTheme({ businessId, template, motion });
      toast.success("Aparência da vitrine salva.");
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível salvar a aparência."));
    } finally {
      setSaving(null);
    }
  }

  async function openPreview() {
    const previewWindow = window.open("", "_blank");
    setPreviewBusy(true);
    try {
      const created = await createPreview({ businessId });
      const url = `${window.location.origin}/loja/${encodeURIComponent(storeSlug)}?previa=${encodeURIComponent(created.token)}`;
      if (previewWindow) previewWindow.location.href = url;
      else router.push(new URL(url).pathname + new URL(url).search);
    } catch (error) {
      previewWindow?.close();
      toast.error(errorMessage(error, "Não foi possível abrir a prévia agora."));
    } finally {
      setPreviewBusy(false);
    }
  }

  return (
    <Section
      title="Aparência da vitrine"
      hint="Escolha o formato e o movimento. As cores, fontes e logo entram automaticamente pela Identidade da Casa."
      action={
        <div className="flex flex-wrap gap-2">
          {settings.store.active ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`/loja/${encodeURIComponent(storeSlug)}`} target="_blank">
                <ExternalLink /> Ver vitrine
              </Link>
            </Button>
          ) : (
            <Button variant="outline" size="sm" disabled={previewBusy || !canEdit} onClick={() => void openPreview()}>
              {previewBusy ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <ExternalLink />} Ver prévia
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <Link href="/estudio?aba=identidade">Ajustar marca</Link>
          </Button>
        </div>
      }
    >
      <div className="grid gap-5">
        {!canEdit && <RoleNote cap="catalogo_editar" />}
        <div>
          <p className="mb-3 text-sm font-medium">Formato</p>
          <div className="grid gap-3 md:grid-cols-3">
            {TEMPLATES.map((item) => {
              const active = theme.template === item.id;
              const key = `${item.id}:${theme.motion}`;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  disabled={saving !== null || !canEdit}
                  onClick={() => void choose({ template: item.id })}
                  className={cn(
                    "rounded-2xl border p-3 text-left transition hover:-translate-y-0.5 hover:shadow-sm focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0 disabled:hover:shadow-none motion-reduce:transition-none motion-reduce:hover:translate-y-0",
                    active ? "border-ember bg-ember-soft/30 ring-ember/20 ring-4" : "bg-card",
                  )}
                >
                  <MiniTemplate template={item.id} colors={colors} />
                  <span className="mt-3 flex items-center justify-between gap-2 font-medium">
                    {item.name}
                    {saving === key ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : active && <Check className="text-ember size-4" aria-hidden="true" />}
                  </span>
                  <span className="text-muted-foreground mt-1 block text-xs leading-relaxed">{item.hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="mb-3 text-sm font-medium">Movimento</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {MOTIONS.map((item) => {
              const active = theme.motion === item.id;
              const key = `${theme.template}:${item.id}`;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  disabled={saving !== null || !canEdit}
                  onClick={() => void choose({ motion: item.id })}
                  className={cn(
                    "min-h-11 rounded-xl border px-3 py-2 text-left transition focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60",
                    active ? "border-ember bg-ember-soft/30" : "bg-card hover:bg-stone-50",
                  )}
                >
                  <span className="flex items-center justify-between gap-2 text-sm font-medium">
                    {item.name}
                    {saving === key ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : active && <Check className="text-ember size-4" aria-hidden="true" />}
                  </span>
                  <span className="text-muted-foreground text-xs">{item.hint}</span>
                </button>
              );
            })}
          </div>
          <p className="text-muted-foreground mt-3 text-xs">
            A vitrine usa essas escolhas com a sua marca. Antes de abrir, use “Ver prévia” para conferir sem expor o link. Movimento é reduzido automaticamente para quem prefere menos animação.
          </p>
        </div>
      </div>
    </Section>
  );
}
