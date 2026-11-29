"use client";

import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, ExternalLink, Loader2, Send } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";

type Link = { link: string; expiresAt: number };

/** QR gerado no navegador (o código de uso único nunca vai para um serviço de terceiros). */
function useQr(url: string | null) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    QRCode.toDataURL(url, { width: 360, margin: 1, errorCorrectionLevel: "M", color: { dark: "#2b1d14", light: "#ffffff" } })
      .then((s) => alive && setSrc(s))
      .catch(() => alive && setSrc(null));
    return () => {
      alive = false;
    };
  }, [url]);
  return url ? src : null;
}

/** Minutos que faltam para o código vencer (atualiza a cada 15 s). */
function useMinutesLeft(expiresAt: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, [expiresAt]);
  return expiresAt ? Math.max(0, Math.ceil((expiresAt - now) / 60000)) : null;
}

/** Ajustes: conectar o Telegram (código de uso único + QR) e escolher o canal dos avisos. */
export function ChannelSettings({ businessId }: { businessId: Id<"businesses"> }) {
  const status = useQuery(api.telegram.linkStatus, { businessId });
  const createLinkCode = useMutation(api.telegram.createLinkCode);
  const unlink = useMutation(api.telegram.unlink);
  const setChannel = useMutation(api.copilot.setNoticeChannel);
  const [link, setLink] = useState<Link | null>(null);
  const [busy, setBusy] = useState<"link" | "unlink" | "channel" | null>(null);
  const qr = useQr(link?.link ?? null);
  const minutes = useMinutesLeft(link?.expiresAt ?? null);
  const expired = minutes === 0;
  // Demo: conta compartilhada, então o botão segue gerando códigos (cada pessoa conecta o seu Telegram).
  const multi = Boolean(status?.demo);
  const shown = status?.linked && !multi ? null : link;

  async function connect() {
    setBusy("link");
    try {
      setLink(await createLinkCode({ businessId }));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function disconnect() {
    setBusy("unlink");
    try {
      await unlink({ businessId });
      setLink(null);
      toast.success(multi ? "Todos os Telegrams foram desconectados." : "Telegram desconectado.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function chooseChannel(value: string) {
    setBusy("channel");
    try {
      await setChannel({ businessId, channel: value === "whatsapp" || value === "telegram" ? value : null });
      toast.success(value === "auto" ? "Avisos pelo último canal que você usar." : `Avisos pelo ${value === "telegram" ? "Telegram" : "WhatsApp"}.`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  if (!status) return <div className="bg-muted h-24 animate-pulse rounded-xl" />;

  return (
    <Section
      title="Telegram e canal dos avisos"
      hint={
        multi
          ? "Na demo, até 10 pessoas podem usar o Boca no Telegram ao mesmo tempo, no mesmo negócio e cada uma na sua conversa. O resumo diário vai para todas; a prévia de um post, só para quem pediu."
          : "O Boca no Telegram é o mesmo do WhatsApp e do app: a conversa é uma só. Avisos, resumo diário e prévias vão para o canal escolhido."
      }
    >
      <div className="grid gap-4 text-sm">
        {!status.configured ? (
          <p className="text-muted-foreground">O Telegram ainda não está configurado neste ambiente.</p>
        ) : status.linked && !multi ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="text-basil size-4" aria-hidden="true" /> Telegram conectado
            </span>
            {status.botUsername && (
              <a
                className="text-primary inline-flex items-center gap-1 underline-offset-2 hover:underline"
                href={`https://t.me/${status.botUsername}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Abrir @{status.botUsername} <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            )}
            <Button variant="outline" size="sm" onClick={() => void disconnect()} disabled={busy !== null}>
              {busy === "unlink" && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              Desconectar
            </Button>
          </div>
        ) : (
          <div className="grid gap-3">
            {multi && (
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  {status.linkedCount > 0 && <CheckCircle2 className="text-basil size-4" aria-hidden="true" />}
                  {status.linkedCount === 0
                    ? "Nenhum Telegram conectado"
                    : status.linkedCount === 1
                      ? "1 pessoa conectada"
                      : `${status.linkedCount} pessoas conectadas`}
                </span>
                {status.linkedCount > 0 && status.canUnlink && (
                  <Button variant="outline" size="sm" onClick={() => void disconnect()} disabled={busy !== null}>
                    {busy === "unlink" && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                    Desconectar todos
                  </Button>
                )}
                {status.linkedCount > 0 && <span className="text-muted-foreground text-xs">Para sair, mande /sair no próprio Telegram.</span>}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => void connect()} disabled={busy !== null}>
                {busy === "link" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
                {shown ? "Gerar outro código" : multi && status.linked ? "Conectar mais um Telegram" : "Conectar Telegram"}
              </Button>
              {!multi && (
                <span className="text-muted-foreground text-xs">Ou mande /start para @{status.botUsername} e compartilhe seu número.</span>
              )}
            </div>
            {shown && (
              <div className="flex flex-wrap items-center gap-4 rounded-xl border p-3">
                {qr && !expired && (
                  // eslint-disable-next-line @next/next/no-img-element -- data URL gerada aqui mesmo
                  <img src={qr} alt="QR code para conectar o Telegram" width={160} height={160} className="rounded-lg" />
                )}
                <div className="grid min-w-0 gap-2">
                  {expired ? (
                    <p>Este código venceu. Gere outro.</p>
                  ) : (
                    <>
                      <p>Aponte a câmera do celular para o QR ou toque no botão. O código vale {minutes} min e funciona uma vez só.</p>
                      <Button asChild variant="outline" size="sm" className="w-fit">
                        <a href={shown.link} target="_blank" rel="noopener noreferrer">
                          Abrir no Telegram <ExternalLink className="size-3.5" aria-hidden="true" />
                        </a>
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        <label className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Avisos, resumo e prévias por</span>
          <NativeSelect
            aria-label="Canal dos avisos"
            className="h-10"
            value={status.noticeChannel ?? "auto"}
            disabled={busy !== null}
            onChange={(e) => void chooseChannel(e.target.value)}
          >
            <NativeSelectOption value="auto">Último canal usado</NativeSelectOption>
            <NativeSelectOption value="whatsapp" disabled={!status.hasWhatsapp}>
              WhatsApp
            </NativeSelectOption>
            <NativeSelectOption value="telegram" disabled={!status.linked}>
              Telegram
            </NativeSelectOption>
          </NativeSelect>
          {status.effectiveChannel && (
            <span className="text-muted-foreground text-xs">agora: {status.effectiveChannel === "telegram" ? "Telegram" : "WhatsApp"}</span>
          )}
        </label>
      </div>
    </Section>
  );
}
