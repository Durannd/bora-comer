"use client";

import { useAction, useMutation } from "convex/react";
import { Check, Clock, Loader2, MapPin, Search, Tag } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Campo } from "@/components/app/campo";
import { HoursEditor } from "@/components/app/hours-editor";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { emptyHours, hoursFormFrom, hoursPayload, type HoursForm } from "@/convex/lib/openingHoursText";
import { classifyLink } from "@/convex/lib/onboardingProfile";
import type { GoogleLookup } from "@/convex/onboarding";

type Found = Extract<GoogleLookup, { status: "ok" }>;

/**
 * Passo 2 do cadastro (QA N05/N06), todo opcional: achar o negócio no Google, horário de funcionamento e
 * ofertas de agora. "Pular" vai direto para a Hoje; nada aqui trava o cadastro.
 */
export function DetailsStep({
  businessId,
  name,
  initial,
}: {
  businessId: Id<"businesses">;
  name: string;
  /** O que a conversa já tinha montado (QA O-11): horário e ofertas vêm preenchidos. */
  initial?: { hours: Array<{ day: number; open: number; close: number }>; offers: string[] };
}) {
  const router = useRouter();
  const lookup = useAction(api.onboarding.googleLookup);
  const save = useMutation(api.onboarding.saveDetails);
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<GoogleLookup | null>(null);
  const [confirmed, setConfirmed] = useState<Found | null>(null);
  const [mapsUrl, setMapsUrl] = useState("");
  const [hours, setHours] = useState<HoursForm>(() => (initial?.hours.length ? hoursFormFrom(initial.hours) : emptyHours()));
  const [offers, setOffers] = useState(() => initial?.offers.join("\n") ?? "");
  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar } = useFalha();

  const search = async () => {
    setSearching(true);
    limpar();
    try {
      setResult(await lookup({ businessId }));
    } catch (e) {
      falhou(e, "Não consegui procurar no Google agora. Você pode colar o link do Maps.");
      setResult({ status: "nao_achou" });
    } finally {
      setSearching(false);
    }
  };

  const confirm = (found: Found) => {
    setConfirmed(found);
    if (found.hours.length) setHours(hoursFormFrom(found.hours));
  };

  const goToday = () => router.replace("/");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    limpar();
    try {
      const offerList = offers
        .split("\n")
        .map((o) => o.trim())
        .filter(Boolean);
      const hoursList = hoursPayload(hours);
      await save({
        businessId,
        ...(hoursList.length ? { hours: hoursList } : {}),
        ...(offerList.length ? { offers: offerList } : {}),
        ...(confirmed ? { placeId: confirmed.placeId, mapsUrl: confirmed.mapsUrl ?? undefined } : mapsUrl.trim() ? { mapsUrl: mapsUrl.trim() } : {}),
      });
      goToday();
    } catch (e) {
      falhou(e, "Não consegui salvar agora. Tente de novo, ou pule e preencha depois em Ajustes.");
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-lg px-4 py-10 sm:py-16">
      <p className="text-muted-foreground mb-2 text-xs font-medium">Passo 2 de 2 (opcional)</p>
      <h1 className="font-display mb-2 text-3xl tracking-tight">Pronto! Mais uns detalhes?</h1>
      <p className="text-muted-foreground mb-6 text-sm">
        Com o horário e as ofertas, os posts saem na hora certa e sem prometer o que você não faz. Dá para pular e preencher depois em
        Ajustes.
      </p>

      <form onSubmit={submit} className="flex flex-col gap-4">
        <Card icon={<MapPin className="text-ember size-4" aria-hidden="true" />} title="Seu negócio no Google">
          {confirmed ? (
            <p className="flex items-start gap-2 text-sm">
              <Check className="text-basil mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                <b>{confirmed.name}</b>
                {confirmed.address && <span className="text-muted-foreground block text-xs">{confirmed.address}</span>}
              </span>
            </p>
          ) : result?.status === "ok" ? (
            <div className="text-sm">
              <p className="mb-1">Achamos este. É o seu?</p>
              <p className="bg-muted mb-3 rounded-lg px-3 py-2">
                <b>{result.name}</b>
                {result.address && <span className="text-muted-foreground block text-xs">{result.address}</span>}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" className="h-11 md:h-9" onClick={() => confirm(result)}>
                  <Check /> É este
                </Button>
                <Button type="button" variant="outline" className="h-11 md:h-9" onClick={() => setResult({ status: "nao_achou" })}>
                  Não é
                </Button>
              </div>
            </div>
          ) : (
            <>
              {result === null && (
                <Button type="button" variant="outline" className="mb-3 h-11 w-full md:h-9" disabled={searching} onClick={() => void search()}>
                  {searching ? <Loader2 className="animate-spin" /> : <Search />} Buscar “{name}” no Google
                </Button>
              )}
              {result?.status === "nao_achou" && (
                <p className="text-muted-foreground mb-3 text-sm">Não achamos no Google. Se tiver a página no Maps, cole o link abaixo.</p>
              )}
              {result?.status === "sem_busca" && (
                <p className="text-muted-foreground mb-3 text-sm">A busca no Google ainda não está ligada aqui. Se tiver a página no Maps, cole o link abaixo.</p>
              )}
              <Campo
                rotulo="Link do Google Maps (opcional)"
                ajuda="No Maps, abra o seu negócio e toque em Compartilhar para copiar o link."
                inputMode="url"
                autoCapitalize="none"
                spellCheck={false}
                problema={(v) => (!v.trim() || classifyLink(v.trim())?.kind === "maps" ? null : "Esse não é um link do Google Maps. Copie de novo pelo botão Compartilhar do Maps, ou deixe em branco.")}
                valor={mapsUrl}
                onValor={setMapsUrl}
                placeholder="https://maps.app.goo.gl/..."
              />
            </>
          )}
        </Card>

        <Card icon={<Clock className="text-ember size-4" aria-hidden="true" />} title="Horário de funcionamento">
          {confirmed?.hours.length ? <p className="text-muted-foreground mb-3 text-xs">Trouxemos do Google. Confira e ajuste se precisar.</p> : null}
          <HoursEditor value={hours} onChange={setHours} />
        </Card>

        <Card icon={<Tag className="text-ember size-4" aria-hidden="true" />} title="Ofertas e promoções de agora">
          <label className="text-sm">
            <span className="mb-1 block">Uma por linha, até 3 (opcional)</span>
            <Textarea
              rows={3}
              maxLength={720}
              value={offers}
              onChange={(e) => setOffers(e.target.value)}
              placeholder={"Ex.: Terça tem 10% de desconto no Pix\nCombo do almoço por R$ 29,90"}
            />
          </label>
        </Card>

        <AvisoDeErro falha={falha} assunto="completar o cadastro" guardado="Seu negócio já está criado, e o que você preencheu aqui continua na tela." />
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Button type="submit" className="bg-ember hover:bg-ember/90 h-11 text-white sm:flex-1" disabled={busy} aria-busy={busy}>
            {busy && <Loader2 className="animate-spin" />} Salvar e ir para a Hoje
          </Button>
          <Button type="button" variant="ghost" className="h-11" disabled={busy} onClick={goToday}>
            Pular por agora
          </Button>
        </div>
      </form>
    </main>
  );
}

function Card({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="bg-card rounded-2xl border p-5">
      <h2 className="mb-3 flex items-center gap-2 font-medium">
        {icon} {title}
      </h2>
      {children}
    </section>
  );
}
