"use client";

import { useConvexAuth } from "convex/react";
import dynamic from "next/dynamic";
import { useEffect, type ReactNode } from "react";
import { useLinkLogin } from "@/hooks/use-link-login";
import s from "./home-gate.module.css";

const Opening = () => <div className={s.opening} role="status" aria-label="Abrindo o Ravi" />;

// O app inteiro e a tela de entrada só baixam para quem precisa deles: a página pública fica leve.
const Dashboard = dynamic(() => import("@/components/app/dashboard").then((m) => m.DashboardPage), { loading: Opening });
const SignInScreen = dynamic(() => import("@/components/app/sign-in-screen").then((m) => m.SignInScreen), { loading: Opening });

/**
 * Decide o que "/" mostra. Enquanto a sessão não resolve, fica a página pública que veio do servidor (ou,
 * para quem já tem sessão, o "abrindo" marcado em app/page.tsx). O link mágico nunca passa pela pública.
 */
export function HomeGate({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const link = useLinkLogin().state;

  useEffect(() => {
    if (!isLoading) delete document.documentElement.dataset.sessao;
  }, [isLoading]);

  if (isAuthenticated) return <Dashboard />;
  const arriving = !isLoading && (link.status !== "idle" || new URLSearchParams(window.location.search).has("code"));
  if (arriving) return <SignInScreen />;
  return (
    <>
      <div className={s.whileOpening}>
        <Opening />
      </div>
      <div className={s.public}>{children}</div>
    </>
  );
}
