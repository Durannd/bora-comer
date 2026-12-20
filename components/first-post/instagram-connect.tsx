"use client";

import { useAction, useQuery } from "convex/react";
import { AtSign, CheckCircle2 } from "lucide-react";
import { useEffect, useState } from "react";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { instagramHelp, markInstagramTrip } from "@/lib/first-post";
import { BigButton, ErrorNote } from "./shell";

/**
 * Um botão que leva à autorização do Instagram. `help` = código da volta (ou "sem_resposta" quando a pessoa
 * voltou sem terminar). `trip`: veio do cadastro, então a volta precisa cair no cadastro de novo.
 */
export function InstagramConnect({ businessId, help, trip = false }: { businessId: Id<"businesses">; help?: string | null; trip?: boolean }) {
  const connections = useQuery(api.integrations.connections, { businessId });
  const start = useAction(api.oauth.startInstagramOAuth);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(help ?? null);
  const { falha, falhou, limpar } = useFalha();

  // Voltou com o botão "voltar" do navegador: a página reaparece como estava, com o botão ainda girando.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setBusy(false);
      setProblem("sem_resposta");
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  if (!connections) return <div className="bg-muted h-14 animate-pulse rounded-2xl" aria-hidden="true" />;
  const instagram = connections.find((c) => c.provider === "instagram");
  if (instagram?.connected) {
    return (
      <p role="status" className="flex items-center gap-3 text-xl font-medium break-words">
        <CheckCircle2 className="text-basil size-7 shrink-0" aria-hidden="true" />
        <span className="min-w-0">Pronto, conectado{instagram.config.igUsername ? `: @${instagram.config.igUsername}` : ""}</span>
      </p>
    );
  }

  async function connect() {
    setBusy(true);
    setProblem(null);
    limpar();
    try {
      const { authorizationUrl } = await start({ businessId });
      if (trip) markInstagramTrip();
      window.location.assign(authorizationUrl);
    } catch (e) {
      falhou(e, "Não consegui abrir o Instagram agora. Tente de novo, ou siga em frente e conecte depois.");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {falha ? (
        <AvisoDeErro falha={falha} assunto="conectar o Instagram" guardado="Nada mudou na sua conta." />
      ) : problem ? (
        <ErrorNote>{instagramHelp(problem)}</ErrorNote>
      ) : (
        <p className="text-base">Sua conta precisa ser profissional. É grátis e você muda no próprio Instagram.</p>
      )}
      <BigButton busy={busy} onClick={() => void connect()}>
        {!busy && <AtSign aria-hidden="true" />} {problem || falha ? "Tentar de novo" : "Conectar Instagram"}
      </BigButton>
    </div>
  );
}
