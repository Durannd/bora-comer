"use client";

// Aba Personagem do negócio simples (`identidade` desligada): escolher um pronto, dar o nome e usar. Uma decisão
// por tela, só fotos prontas; o 3D roda uma vez, fora da tela, para tirar a foto com as cores do negócio
// (é ela que aparece no vídeo). Regras do que muda e do que fica: lib/simple-character.ts.
import { useMutation, useQuery } from "convex/react";
import dynamic from "next/dynamic";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { BigButton, ErrorNote, QuietButton, SecondButton } from "@/components/first-post/shell";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { CharacterConfig } from "@/convex/lib/contracts/character";
import { errorMessage } from "@/lib/errors";
import { imageSrc } from "@/lib/media-url";
import { buildSimpleCharacter, hasBrandColors, isDetailed, isOff, SIMPLE_MODELS, simpleModelOf, suggestedName, withAppearances, type SimpleModel } from "@/lib/simple-character";
import { cn } from "@/lib/utils";

const CharacterPortrait = dynamic(() => import("./stage").then((m) => m.CharacterPortrait), { ssr: false });

/** Mesmo lado da foto do criador completo: nítida no começo do vídeo, em tela cheia. */
const SHOT_SIZE = 1024;
const SHOT_WAIT_MS = 15_000;

type Screen = "salvo" | "aviso" | "escolher" | "nome" | "gostou";

export default function SimpleCharacter({ business }: { business: Doc<"businesses"> }) {
  const rows = useQuery(api.characters.list, { businessId: business._id });
  const save = useMutation(api.characters.save);
  const uploadUrl = useMutation(api.characters.generateUploadUrl);
  const [screen, setScreen] = useState<Screen>("salvo");
  const [model, setModel] = useState<SimpleModel | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (rows === undefined) return <Skeleton className="h-[60dvh] rounded-3xl" aria-busy="true" aria-label="Carregando o personagem" />;

  const saved = rows.find((r) => r.active) ?? rows[0] ?? null;
  const now: Screen = screen === "salvo" && !saved ? "escolher" : screen;

  function go(next: Screen) {
    setError(null);
    setScreen(next);
  }

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      setScreen("salvo");
    } catch (e) {
      setError(errorMessage(e, "Não deu para salvar agora. Tente de novo."));
    } finally {
      setBusy(false);
    }
  }

  const apply = (config: CharacterConfig, image: string, taken: Blob | null) =>
    run(async () => {
      // Sem a foto tirada aqui, vai a pronta do modelo: sem foto nenhuma o personagem não entra no vídeo.
      const shot = taken ?? (await (await fetch(image)).blob());
      const url = await uploadUrl({ businessId: business._id, purpose: "miniatura" });
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": shot.type }, body: shot });
      if (!res.ok) throw new Error("upload");
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      // Personagem feito com mais detalhes não é sobrescrito: o novo entra no lugar e o antigo fica guardado.
      const characterId = saved && !isDetailed(saved.config) ? saved._id : undefined;
      await save({ businessId: business._id, characterId, config, thumbnailStorageId: storageId, makeActive: true });
    });

  const note = error && <ErrorNote>{error}</ErrorNote>;

  if (now === "salvo" && saved) {
    const off = isOff(saved.config);
    const photo = imageSrc(saved.portraitUrls?.neutro ?? saved.thumbnailUrl) ?? simpleModelOf(saved.config)?.image;
    const toggle = () =>
      run(() => save({ businessId: business._id, characterId: saved._id, config: withAppearances(saved.config, off), makeActive: true }));
    const swap = () => go(isDetailed(saved.config) ? "aviso" : "escolher");
    return (
      <Panel title={saved.config.name}>
        {photo && <Photo src={photo} alt={saved.config.name} className={cn(off && "opacity-60 grayscale")} />}
        <p role="status">{off ? "Está fora dos próximos vídeos." : "É o personagem dos seus vídeos. O Ravi escolhe em quais ele combina."}</p>
        {note}
        {off ? (
          <>
            <BigButton busy={busy} onClick={toggle}>
              Usar nos vídeos
            </BigButton>
            <SecondButton disabled={busy} onClick={swap}>
              Trocar
            </SecondButton>
          </>
        ) : (
          <>
            <BigButton disabled={busy} onClick={swap}>
              Trocar
            </BigButton>
            <QuietButton disabled={busy} aria-busy={busy} onClick={toggle}>
              Não usar personagem nos vídeos
            </QuietButton>
          </>
        )}
      </Panel>
    );
  }

  if (now === "aviso" && saved) {
    return (
      <Panel title={`Trocar ${saved.config.name}?`}>
        <p>Este personagem foi feito com mais detalhes. Se você trocar, a aparência dele sai dos próximos vídeos e não dá para voltar por aqui.</p>
        <p>O nome e a voz continuam.</p>
        <BigButton onClick={() => go("salvo")}>Ficar com {saved.config.name}</BigButton>
        <SecondButton onClick={() => go("escolher")}>Trocar mesmo assim</SecondButton>
      </Panel>
    );
  }

  if (now === "nome" && model) {
    return (
      <Panel title="Qual vai ser o nome?">
        <Photo src={model.image} alt={model.description} className="max-w-48" />
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) go("gostou");
          }}
        >
          <Input
            aria-label="Nome do personagem"
            required
            maxLength={40}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="bg-card h-14 rounded-2xl px-4 text-lg md:text-lg"
          />
          <p className="text-muted-foreground text-base">Pode deixar esse ou escrever outro.</p>
          <BigButton type="submit" disabled={!name.trim()}>
            Continuar
          </BigButton>
          <QuietButton type="button" onClick={() => go("escolher")}>
            Voltar
          </QuietButton>
        </form>
      </Panel>
    );
  }

  if (now === "gostou" && model) {
    const config = buildSimpleCharacter(business, model, name, saved?.config);
    return (
      <Confirm
        model={model}
        config={config}
        colored={hasBrandColors(business)}
        busy={busy}
        note={note}
        onUse={(shot) => apply(config, model.image, shot)}
        onOther={() => go("escolher")}
      />
    );
  }

  return (
    <Panel title="Escolha um personagem">
      <p>Ele aparece nos vídeos do seu negócio e fala por você.</p>
      <ul className="grid grid-cols-2 gap-3">
        {SIMPLE_MODELS.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              aria-label={`${m.name}, ${m.description}`}
              onClick={() => {
                setModel(m);
                setName(suggestedName(m, saved?.config));
                go("nome");
              }}
              className="bg-card hover:border-ember focus-visible:ring-ring/50 w-full overflow-hidden rounded-2xl border-2 text-center outline-none focus-visible:ring-[3px]"
            >
              <Photo src={m.image} alt="" className="rounded-none" />
              <span className="block px-2 py-3 text-lg font-medium">{m.name}</span>
            </button>
          </li>
        ))}
      </ul>
      {saved && <QuietButton onClick={() => go("salvo")}>Voltar</QuietButton>}
    </Panel>
  );
}

/** Uma tela, uma decisão. Ao trocar de tela, a leitura recomeça pelo título, no alto. */
function Panel({ title, children }: { title: string; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView({ block: "nearest" });
  }, [title]);
  return (
    <section className="mx-auto w-full max-w-md space-y-5 pb-6 text-lg leading-relaxed">
      <h2 ref={ref} tabIndex={-1} className="font-display scroll-mt-20 text-3xl leading-tight tracking-tight break-words outline-none">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Photo({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} width={512} height={512} className={cn("bg-ember-soft mx-auto aspect-square w-full rounded-3xl object-contain", className)} />
  );
}

/** "Gostou?": tira uma foto só, com as cores do negócio. Celular sem 3D usa a foto pronta do modelo. */
function Confirm({
  model,
  config,
  colored,
  busy,
  note,
  onUse,
  onOther,
}: {
  model: SimpleModel;
  config: CharacterConfig;
  colored: boolean;
  busy: boolean;
  note: ReactNode;
  onUse: (shot: Blob | null) => void;
  onOther: () => void;
}) {
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const url = shot?.url;

  useEffect(() => {
    if (shot || failed) return;
    const timer = window.setTimeout(() => setFailed(true), SHOT_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [shot, failed]);

  useEffect(() => (url ? () => URL.revokeObjectURL(url) : undefined), [url]);

  const keep = (blob: Blob | null) => (blob ? setShot((s) => s ?? { blob, url: URL.createObjectURL(blob) }) : setFailed(true));

  const waiting = !shot && !failed;
  return (
    <Panel title="Gostou?">
      {waiting && (
        <div aria-hidden className="pointer-events-none fixed top-0" style={{ left: -SHOT_SIZE * 2, width: SHOT_SIZE, height: SHOT_SIZE }}>
          <Guard onFail={() => setFailed(true)}>
            <CharacterPortrait
              config={config}
              size={SHOT_SIZE}
              onShot={(canvas) => canvas.toBlob((b) => keep(b), "image/png")}
              onStatus={(s) => s === "error" && setFailed(true)}
            />
          </Guard>
        </div>
      )}
      <Photo src={shot?.url ?? model.image} alt={`${config.name}, ${model.description}`} className={cn(waiting && "animate-pulse")} />
      <p role="status">
        <span className="font-semibold">{config.name}</span>
        {waiting ? ". O Ravi está arrumando a roupa." : shot && colored ? " já está com as cores do seu negócio." : " vai aparecer assim nos seus vídeos."}
      </p>
      {note}
      <BigButton busy={busy || waiting} onClick={() => onUse(shot?.blob ?? null)}>
        Usar este
      </BigButton>
      <SecondButton disabled={busy} onClick={onOther}>
        Escolher outro
      </SecondButton>
    </Panel>
  );
}

/** O 3D não abriu neste aparelho: segue com a foto pronta em vez de derrubar a página. */
class Guard extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
