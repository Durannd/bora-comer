"use client";

import { useAction, useMutation } from "convex/react";
import { Camera, Check, Link2, Loader2, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { prepareMedia } from "@/components/studio/prepare-media";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { suggestionNotice } from "@/convex/lib/brandKit";
import { useCan } from "@/hooks/use-business";
import { entenderErro } from "@/lib/errors";
import { cn } from "@/lib/utils";

const AUTO = ["instagram", "site", "material"] as const;
type AutoSource = (typeof AUTO)[number];
const SKIP_KEY = "ravi:cores-da-marca-pulou:";

const skipped = (id: string) => {
  try {
    return window.localStorage.getItem(SKIP_KEY + id) === "1";
  } catch {
    return false;
  }
};

/**
 * As cores da marca sem formulário: uma pergunta opcional (link ou foto) e, quando o Ravi já tirou as cores
 * sozinho, o aviso com [Pode usar] e [Não gostei]. `ask`: mostra a pergunta quando ainda não há nada.
 * `big`: botões grandes (passos do primeiro post).
 */
export function BrandColors({ business, ask = false, big = false }: { business: Doc<"businesses">; ask?: boolean; big?: boolean }) {
  const canEdit = useCan("negocio_editar");
  const [hidden, setHidden] = useState(() => typeof window !== "undefined" && skipped(business._id));
  if (!canEdit || business.isDemo) return null;
  const kit = business.brandKit;
  const source = kit?.source as AutoSource | undefined;
  if (kit?.colors && !kit.confirmed && source && AUTO.includes(source)) return <Notice business={business} source={source} big={big} />;
  if (kit || !ask || hidden) return null;
  return (
    <Ask
      business={business}
      big={big}
      onSkip={() => {
        try {
          window.localStorage.setItem(SKIP_KEY + business._id, "1");
        } catch {
          // Sem armazenamento: pula só agora.
        }
        setHidden(true);
      }}
    />
  );
}

const btn = (big: boolean) => (big ? "h-auto min-h-14 w-full rounded-2xl px-5 py-3 text-lg whitespace-normal" : "min-h-11");

function Swatches({ colors }: { colors: Array<string | undefined> }) {
  return (
    <span className="flex shrink-0 gap-1.5" aria-hidden="true">
      {colors.filter(Boolean).map((c) => (
        <span key={c} className="size-7 rounded-full border shadow-sm" style={{ background: c }} />
      ))}
    </span>
  );
}

function Notice({ business, source, big }: { business: Doc<"businesses">; source: AutoSource; big: boolean }) {
  const decide = useMutation(api.brand.decide);
  const [busy, setBusy] = useState<null | "sim" | "nao">(null);
  const [problem, setProblem] = useState<string | null>(null);
  const colors = business.brandKit!.colors!;
  const choose = async (use: boolean) => {
    setBusy(use ? "sim" : "nao");
    setProblem(null);
    try {
      await decide({ businessId: business._id, use });
    } catch (e) {
      setProblem(entenderErro(e).texto);
    } finally {
      setBusy(null);
    }
  };
  return (
    <section aria-label="As cores da sua marca" className="bg-card space-y-3 rounded-2xl border p-4">
      <p className="flex items-center gap-3">
        <Swatches colors={[colors.primary, colors.secondary, colors.accent]} />
        <span>{suggestionNotice(colors, source)}</span>
      </p>
      {problem && <p role="alert">{problem}</p>}
      <div className={cn("flex gap-2", big ? "flex-col" : "flex-wrap")}>
        <Button className={cn("bg-basil hover:bg-basil/90 text-white", btn(big))} disabled={busy !== null} onClick={() => void choose(true)}>
          {busy === "sim" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />} Ficou bom
        </Button>
        <Button variant="outline" className={btn(big)} disabled={busy !== null} onClick={() => void choose(false)}>
          {busy === "nao" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <X aria-hidden="true" />} Não gostei
        </Button>
      </div>
    </section>
  );
}

function Ask({ business, big, onSkip }: { business: Doc<"businesses">; big: boolean; onSkip: () => void }) {
  const fromSite = useAction(api.brand.suggestFromSite);
  const fromMaterial = useAction(api.brand.suggestFromMaterial);
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // Deu certo: a sugestão fica gravada e o aviso (Notice) aparece sozinho no lugar desta pergunta.
  const run = async (work: () => Promise<{ ok: boolean; message: string }>) => {
    setBusy(true);
    setProblem(null);
    try {
      const out = await work();
      if (!out.ok) setProblem(out.message);
    } catch (e) {
      setProblem(entenderErro(e).texto);
    } finally {
      setBusy(false);
    }
  };

  const sendLink = (event: FormEvent) => {
    event.preventDefault();
    if (link.trim()) void run(() => fromSite({ businessId: business._id, url: link.trim() }));
  };

  const sendFile = (file: File | undefined) => {
    if (!file) return;
    void run(async () => {
      const pdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      const prepared = pdf ? { blob: file, type: "application/pdf" } : await prepareMedia(file);
      if (!pdf && !prepared.type.startsWith("image/")) return { ok: false, message: "Mande uma foto ou um PDF." };
      const url = await generateUploadUrl();
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": prepared.type }, body: prepared.blob });
      if (!res.ok) return { ok: false, message: "A foto não chegou. Confira a internet e tente de novo." };
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      return fromMaterial({ businessId: business._id, storageId });
    });
  };

  return (
    <section aria-labelledby="cores-marca-t" className="bg-card space-y-3 rounded-2xl border p-4">
      <div>
        <h2 id="cores-marca-t" className={cn("font-medium", big && "text-lg")}>
          Tem site ou alguma foto com as cores da sua marca?
        </h2>
        <p className="text-muted-foreground text-base">Pode ser o cartão, o cardápio ou a fachada. Assim os posts saem com as suas cores.</p>
      </div>
      {busy ? (
        <p role="status" className="flex items-center gap-2">
          <Loader2 className="text-ember size-5 animate-spin" aria-hidden="true" /> Olhando as cores…
        </p>
      ) : (
        <>
          <form onSubmit={sendLink} className={cn("flex gap-2", big ? "flex-col" : "flex-wrap")}>
            <Input
              type="text"
              inputMode="url"
              autoComplete="url"
              aria-label="Link do site"
              placeholder="Exemplo: docesdaana.com.br"
              maxLength={300}
              value={link}
              onChange={(e) => setLink(e.target.value)}
              className={cn("bg-background min-w-0 flex-1", big ? "h-14 rounded-2xl px-4 text-lg md:text-lg" : "min-h-11")}
            />
            <Button type="submit" variant="outline" className={btn(big)} disabled={!link.trim()}>
              <Link2 aria-hidden="true" /> Usar este link
            </Button>
          </form>
          <input
            ref={input}
            type="file"
            accept="image/*,.heic,.heif,application/pdf,.pdf"
            className="hidden"
            aria-label="Escolher uma foto ou PDF"
            onChange={(e) => {
              sendFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <div className={cn("flex gap-2", big ? "flex-col" : "flex-wrap")}>
            <Button variant="outline" className={btn(big)} onClick={() => input.current?.click()}>
              <Camera aria-hidden="true" /> Mandar uma foto
            </Button>
            <Button variant="ghost" className={cn(btn(big), "underline underline-offset-4")} onClick={onSkip}>
              Pular
            </Button>
          </div>
        </>
      )}
      {problem && (
        <p role="alert" className="bg-ember-soft/60 rounded-xl px-3 py-2 text-base">
          {problem}
        </p>
      )}
    </section>
  );
}
