"use client";

import dynamic from "next/dynamic";
import { useEffect, type ReactNode } from "react";
import { AuthRecovery } from "@/components/app/auth-boot";
import { useAuthBoot } from "@/hooks/use-auth-boot";
import { useBusiness } from "@/hooks/use-business";
import { useLinkLogin } from "@/hooks/use-link-login";
import { useRouteGate } from "@/hooks/use-route-gate";
import s from "./home-gate.module.css";

const Opening = () => (
  <div className={s.opening} role="status">
    <span className={s.spinner} aria-hidden="true" />
    <span>Abrindo o Ravi…</span>
  </div>
);

// O app inteiro e a tela de entrada só baixam para quem precisa deles: a página pública fica leve.
const Dashboard = dynamic(() => import("@/components/app/dashboard").then((m) => m.DashboardPage), { loading: Opening });
const SignInScreen = dynamic(() => import("@/components/app/sign-in-screen").then((m) => m.SignInScreen), { loading: Opening });

/** Quem já entrou: a Hoje ou, com ela desligada, segue para Posts sem a Hoje piscar. Sem negócio, a Hoje leva ao cadastro. */
function SignedInHome() {
  const open = useRouteGate();
  const business = useBusiness();
  return open || business === null ? <Dashboard /> : <Opening />;
}

/**
 * Decide o que "/" mostra. Enquanto a sessão não resolve, fica a página pública que veio do servidor (ou,
 * para quem já tem sessão, o "abrindo" marcado em app/page.tsx). O link mágico nunca passa pela pública.
 */
export function HomeGate({ children }: { children: ReactNode }) {
  const boot = useAuthBoot();
  const link = useLinkLogin().state;
  const holdForSession = boot.holdForSession || boot.needsRecovery;

  useEffect(() => {
    if (holdForSession) document.documentElement.dataset.sessao = "abrindo";
    else if (!boot.isLoading) delete document.documentElement.dataset.sessao;
  }, [boot.isLoading, holdForSession]);

  if (boot.isAuthenticated) return <SignedInHome />;
  const arriving = !boot.isLoading && (link.status !== "idle" || new URLSearchParams(window.location.search).has("code"));
  if (arriving) return <SignInScreen />;
  return (
    <>
      <div className={s.whileOpening}>
        {boot.needsRecovery ? <AuthRecovery websocketConnected={boot.connection.isWebSocketConnected} /> : <Opening />}
      </div>
      <div className={s.public}>{children}</div>
    </>
  );
}
