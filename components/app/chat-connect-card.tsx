"use client";

import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, ExternalLink, Loader2, MessageCircle, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { TELEGRAM_WHY, TelegramConnect } from "@/components/first-post/telegram-connect";
import { hasFeature } from "@/convex/lib/features";
import { useCan } from "@/hooks/use-business";
import { useIsTouch, useMinutesLeft, useQr } from "@/hooks/use-telegram-link";
import { errorMessage } from "@/lib/errors";

const EXAMPLES = ["Faz um post pra sexta", "Como tá minha semana?", "Tem avaliação nova pra responder?"];

/**
 * Hoje: "Fale com o Ravi pelo Telegram". Mesmo fluxo de Ajustes (código de uso único + deep link
 * t.me/<bot>?start=<código>), aqui na página de início para quem nunca abriria Ajustes (visitantes da demo).
 * No computador mostra o QR; no celular, o botão abre o Telegram direto. Conectado (fora da demo), vira
 * uma linha curta. Na demo a conta é compartilhada, então o cartão segue oferecendo a conexão a cada pessoa.
 */
export function ChatConnectCard({ business }: { business: Doc<"businesses"> }) {
  const canChat = useCan("copiloto_usar");
  const status = useQuery(api.telegram.linkStatus, canChat ? { businessId: business._id } : "skip");
  const createLinkCode = useMutation(api.telegram.createLinkCode);
  const touch = useIsTouch();
  const [link, setLink] = useState<{ link: string; expiresAt: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [baseline, setBaseline] = useState<number | null>(null);
  const qr = useQr(touch ? null : (link?.link ?? null));
  const minutes = useMinutesLeft(link?.expiresAt ?? null);
  const expired = minutes === 0;

  if (!canChat || !status || !status.configured) return null;
  const demo = status.demo;
  const bot = status.botUsername;
  const examples = business.isDemo ? ["Faz um post do smash", ...EXAMPLES.slice(1)] : EXAMPLES;

  // Demo: a conta é compartilhada, então "conectado" é o número de conversas subir depois do QR desta pessoa
  // (se outra pessoa conectar no mesmo minuto, também conta; aceitável na demo).
  const justLinked = demo && baseline !== null && status.linkedCount > baseline;
  if ((status.linked && !demo) || justLinked) {
    return (
      <section aria-label="Conversa pelo Telegram" className="bg-card flex flex-wrap items-center gap-3 rounded-2xl border px-5 py-3 text-sm">
        <CheckCircle2 className="text-basil size-5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="font-medium">Telegram conectado.</span>{" "}
          <span className="text-muted-foreground">Mande uma mensagem quando quiser, por exemplo: “{examples[1]}”</span>
        </span>
        {bot && (
          <Button asChild variant="outline" size="sm">
            <a href={`https://t.me/${bot}`} target="_blank" rel="noopener noreferrer">
              Abrir conversa <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          </Button>
        )}
      </section>
    );
  }

  if (!hasFeature(business, "ajustes_avancados")) {
    return (
      <section aria-labelledby="conecte-telegram-titulo" className="bg-card space-y-4 rounded-2xl border p-5">
        <h2 id="conecte-telegram-titulo" className="font-display text-2xl tracking-tight">
          Conecte seu Telegram
        </h2>
        <p className="text-base">{TELEGRAM_WHY}</p>
        <div className="max-w-md">
          <TelegramConnect businessId={business._id} />
        </div>
      </section>
    );
  }

  async function connect() {
    setBusy(true);
    try {
      const before = status?.linkedCount ?? 0;
      const created = await createLinkCode({ businessId: business._id });
      setLink(created);
      setBaseline(before);
      // Celular: abre o Telegram direto (o app pega o link t.me).
      if (touch) window.location.href = created.link;
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const showCode = link && !expired;

  return (
    <section
      aria-labelledby="fale-telegram-titulo"
      className="border-ember/25 from-ember/10 to-card overflow-hidden rounded-2xl border bg-gradient-to-br p-5"
    >
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex items-center gap-2">
            <span className="bg-ember/10 text-ember grid size-9 shrink-0 place-items-center rounded-full" aria-hidden="true">
              <Send className="size-4" />
            </span>
            <h2 id="fale-telegram-titulo" className="font-display text-xl tracking-tight">
              Fale com o Ravi pelo Telegram
            </h2>
          </div>
          <p className="text-muted-foreground text-sm">
            É a mesma ajuda deste app, numa conversa no seu celular. Você não precisa criar bot nem colar código de desenvolvedor. Peça do seu jeito:
          </p>
          <ul className="flex flex-wrap gap-2" aria-label="Exemplos do que pedir">
            {examples.map((e) => (
              <li key={e} className="bg-background/80 rounded-full border px-3 py-1 text-sm">
                “{e}”
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {showCode && touch ? (
              <Button asChild size="lg">
                <a href={link.link} target="_blank" rel="noopener noreferrer">
                  <Send className="size-4" aria-hidden="true" /> Abrir no Telegram
                </a>
              </Button>
            ) : (
              <Button size="lg" onClick={() => void connect()} disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
                {touch ? "Abrir no Telegram" : link ? "Gerar outro QR" : "Mostrar QR para conectar"}
              </Button>
            )}
            {demo && status.linkedCount > 0 && (
              <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
                <MessageCircle className="size-3.5" aria-hidden="true" />
                {status.linkedCount === 1 ? "1 pessoa já está conversando" : `${status.linkedCount} pessoas já estão conversando`}
              </span>
            )}
            {!demo && status.hasWhatsapp && (
              <span className="text-muted-foreground text-xs">Seu WhatsApp também já fala com o Ravi.</span>
            )}
          </div>
          {expired && <p className="text-muted-foreground text-xs">Esse código venceu. Gere outro.</p>}
          {showCode && (
            <p className="text-muted-foreground text-xs">
              {touch ? "Se o Telegram não abriu, toque no botão. " : "Aponte a câmera do celular para o QR. "}
              Depois, é só tocar em Iniciar na conversa. O código vale {minutes} min e funciona uma vez só.
            </p>
          )}
        </div>
        {!touch && showCode && (
          <div className="flex shrink-0 flex-col items-center gap-2">
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element -- data URL gerada aqui mesmo
              <img src={qr} alt="QR code para abrir a conversa no Telegram" width={168} height={168} className="rounded-xl border bg-white p-1" />
            ) : (
              <div className="bg-muted size-[168px] animate-pulse rounded-xl" />
            )}
            <a
              href={link.link}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary inline-flex items-center gap-1 text-sm underline-offset-2 hover:underline"
            >
              Abrir no Telegram <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          </div>
        )}
      </div>
    </section>
  );
}
