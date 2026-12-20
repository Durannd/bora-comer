"use client";

import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, Send } from "lucide-react";
import { useState } from "react";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useIsTouch, useMinutesLeft, useQr } from "@/hooks/use-telegram-link";
import { BigButton, ErrorNote, SecondButton } from "./shell";

export const TELEGRAM_WHY = "É por lá que eu te mostro os posts e você diz se pode publicar.";

/**
 * Um botão grande. No celular abre o Telegram direto; no computador mostra o QR e o link. A conexão é
 * percebida sozinha (a consulta é viva) e a tela troca para "Pronto, conectado".
 */
export function TelegramConnect({ businessId }: { businessId: Id<"businesses"> }) {
  const status = useQuery(api.telegram.linkStatus, { businessId });
  const createLinkCode = useMutation(api.telegram.createLinkCode);
  const reuse = useMutation(api.telegram.reuseTelegram);
  const touch = useIsTouch();
  const [link, setLink] = useState<{ link: string; expiresAt: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar } = useFalha();
  const [other, setOther] = useState(false);
  const expired = useMinutesLeft(link?.expiresAt ?? null) === 0;
  const open = link && !expired ? link.link : null;
  const qr = useQr(touch ? null : open);

  if (!status) return <div className="bg-muted h-14 animate-pulse rounded-2xl" aria-hidden="true" />;
  if (status.linked) {
    return (
      <p role="status" className="flex items-center gap-3 text-xl font-medium">
        <CheckCircle2 className="text-basil size-7 shrink-0" aria-hidden="true" /> Pronto, conectado
      </p>
    );
  }

  async function connect() {
    setBusy(true);
    limpar();
    try {
      const created = await createLinkCode({ businessId });
      setLink(created);
      if (touch) window.location.href = created.link;
    } catch (e) {
      falhou(e, "Não consegui abrir o Telegram agora. Tente de novo, ou faça isso depois.");
    } finally {
      setBusy(false);
    }
  }

  async function connectSame() {
    setBusy(true);
    limpar();
    try {
      await reuse({ businessId });
    } catch (e) {
      falhou(e, "Não consegui ligar este negócio agora. Tente de novo, ou conecte outro Telegram.");
    } finally {
      setBusy(false);
    }
  }

  // Já conversa com o Ravi por outro negócio: um toque liga este também.
  if (status.canReuse && !other) {
    return (
      <div className="space-y-4">
        <p className="text-base">Você já fala comigo no Telegram. Quer cuidar deste negócio por lá também?</p>
        <BigButton busy={busy} onClick={() => void connectSame()}>
          {!busy && <Send aria-hidden="true" />} Usar o mesmo Telegram
        </BigButton>
        <SecondButton disabled={busy} onClick={() => { limpar(); setOther(true); }}>
          Conectar outro Telegram
        </SecondButton>
        <AvisoDeErro falha={falha} assunto="conectar o Telegram" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {open && !touch && (
        <div className="bg-card flex flex-col items-center gap-3 rounded-2xl border p-5 text-center">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element -- data URL gerada aqui mesmo
            <img src={qr} alt="Código para abrir o Telegram com a câmera do celular" width={200} height={200} className="rounded-xl bg-white p-1" />
          ) : (
            <div className="bg-muted size-[200px] animate-pulse rounded-xl" />
          )}
          <p className="text-base">Aponte a câmera do celular para este quadrado. No Telegram, toque em INICIAR.</p>
          <a href={open} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center text-base underline underline-offset-4">
            Ou abra o Telegram neste computador
          </a>
        </div>
      )}
      {touch && (
        <p className="text-base">
          O Telegram vai abrir. Toque em <b>INICIAR</b>, embaixo. Depois volte para cá.
        </p>
      )}
      {open && touch ? (
        <BigButton asChild>
          <a href={open}>
            <Send aria-hidden="true" /> Abrir o Telegram
          </a>
        </BigButton>
      ) : (
        !open && (
          <BigButton busy={busy} onClick={() => void connect()}>
            {!busy && <Send aria-hidden="true" />} Conectar Telegram
          </BigButton>
        )
      )}
      {expired && <ErrorNote>Passou do tempo. Toque no botão de novo.</ErrorNote>}
      <AvisoDeErro falha={falha} assunto="conectar o Telegram" />
    </div>
  );
}
