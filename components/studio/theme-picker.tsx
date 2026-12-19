"use client";

// Seletor "Tema da casa" do editor de carrossel: temas prontos da Identidade da Casa + os gerados, com a
// capa desenhada em cada um (mesmo palco Konva da exportação). "Gerar outro tema" pede uma variação
// coerente à IA e já aplica. Trocar o tema vale para todos os slides; o texto do dono não muda.
import { useAction, useQuery } from "convex/react";
import { Loader2, Palette, Sparkles } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { applyThemeToSlides } from "@/convex/lib/brandKit";
import type { CarouselTheme } from "@/convex/lib/contracts/brand";
import { restyleSlides, slidesLook } from "@/convex/lib/looks";
import type { Aspect, Slide } from "@/convex/lib/slides";
import { useCan, useFeature } from "@/hooks/use-business";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import type { ResolveMedia } from "./render-slide";
import { SlideThumb } from "./slide-canvas";

/** Tira o tema dos slides (volta às cores e fontes padrão do app). */
export function stripTheme(slides: Slide[], aspect: Aspect, brand?: string): Slide[] {
  const bare = slides.map((s) => {
    const { theme: _drop, ...rest } = s;
    void _drop;
    return rest;
  });
  const look = slidesLook(bare);
  return look === "classico" ? bare : restyleSlides(bare, look, { brand, aspect });
}

export function ThemePicker({
  businessId,
  slides,
  aspect,
  resolve,
  brand,
  onChange,
}: {
  businessId: Id<"businesses">;
  slides: Slide[];
  aspect: Aspect;
  resolve: ResolveMedia;
  brand?: string;
  onChange: (slides: Slide[]) => void;
}) {
  const data = useQuery(api.brand.get, { businessId });
  const generate = useAction(api.brand.generateTheme);
  const identity = useFeature("identidade");
  const canEdit = useCan("negocio_editar");
  const [busy, setBusy] = useState(false);
  const cover = slides[0];
  const current = cover?.theme?.id;
  const logoUrl = data?.kit?.logoUrl;
  const previews = useMemo(
    () =>
      cover && data
        ? data.themes.map((t) => ({ theme: t, slide: applyThemeToSlides([cover], t, { logoUrl, brand, aspect, keepLook: true })[0] }))
        : [],
    [cover, data, logoUrl, brand, aspect],
  );
  if (!cover || !data) return null;

  const applyTheme = (t: CarouselTheme) => onChange(applyThemeToSlides(slides, t, { logoUrl, brand, aspect }));

  async function another() {
    setBusy(true);
    try {
      const t = await generate({ businessId });
      applyTheme(t);
      toast.success(`Tema “${t.name}” criado e aplicado.`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline gap-2">
        <span className="text-xs font-semibold">Tema da casa</span>
        {identity && !data.kit?.confirmed && (
          <Link href="/estudio?aba=identidade" className="text-ember truncate text-xs underline underline-offset-2">
            Monte a Identidade da Casa
          </Link>
        )}
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1" role="radiogroup" aria-label="Tema da casa">
        <button
          role="radio"
          aria-checked={!current}
          onClick={() => current && onChange(stripTheme(slides, aspect, brand))}
          className={cn(
            "flex w-[68px] shrink-0 flex-col items-center justify-center gap-1 rounded-md border border-dashed p-1 text-[11px] leading-tight",
            !current ? "bg-foreground/5 ring-foreground ring-2" : "hover:bg-muted",
          )}
        >
          <Palette className="text-muted-foreground size-5" aria-hidden="true" />
          <span className="text-center">Padrão</span>
        </button>
        {previews.map(({ theme, slide }) => (
          <button
            key={theme.id}
            role="radio"
            aria-checked={current === theme.id}
            title={theme.name}
            onClick={() => current !== theme.id && applyTheme(theme)}
            className={cn(
              "flex w-[68px] shrink-0 flex-col items-center gap-1 rounded-md p-1 text-[11px] leading-tight",
              current === theme.id ? "bg-foreground/5 ring-foreground ring-2" : "hover:bg-muted",
            )}
          >
            <SlideThumb slide={slide} aspect={aspect} resolve={resolve} className="w-full rounded-sm" />
            <span className={cn("line-clamp-2 text-center", current === theme.id && "font-semibold")}>{theme.name}</span>
          </button>
        ))}
        {canEdit && (
          <button
            onClick={another}
            disabled={busy}
            className="hover:bg-muted flex w-[68px] shrink-0 flex-col items-center justify-center gap-1 rounded-md border border-dashed p-1 text-[11px] leading-tight max-sm:min-h-11"
          >
            {busy ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <Sparkles className="text-ember size-5" aria-hidden="true" />}
            <span className="text-center">{busy ? "Criando…" : "Gerar outro tema"}</span>
          </button>
        )}
      </div>
    </div>
  );
}
