"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { use, useEffect } from "react";
import { AuthOpening, AuthRecovery } from "@/components/app/auth-boot";
import { FullOnboarding } from "@/components/app/onboarding-full";
import { SignInScreen } from "@/components/app/sign-in-screen";
import { FirstPostFlow } from "@/components/first-post/flow";
import { Questions } from "@/components/first-post/questions";
import { BigButton, StepShell } from "@/components/first-post/shell";
import { api } from "@/convex/_generated/api";
import { useAuthBoot } from "@/hooks/use-auth-boot";
import { useMembership } from "@/hooks/use-business";

type Search = { modo?: string | string[]; comecar?: string | string[] };

/**
 * Do "Começar grátis" ao primeiro post: e-mail, código, três perguntas, Telegram, Instagram, foto e post.
 * Cada tela é uma decisão, e o passo sai do estado do servidor. Nada de dado de exemplo.
 * `?comecar=1`: veio da página inicial; quem já terminou vai para Posts. Sem ele (o link "Cadastrar outro
 * negócio" do app), quem já terminou cadastra mais um. `?modo=completo`: o cadastro conversado de antes.
 */
export default function NovoNegocioPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { modo, comecar } = use(searchParams);
  const boot = useAuthBoot();
  const me = useQuery(api.tenancy.me, boot.isAuthenticated ? {} : "skip");
  const active = useMembership();
  const { signOut } = useAuthActions();

  if (boot.needsRecovery) return <AuthRecovery websocketConnected={boot.connection.isWebSocketConnected} />;
  if (boot.isLoading || boot.holdForSession || (boot.isAuthenticated && me === undefined)) return <AuthOpening />;
  if (!boot.isAuthenticated || !me) return <SignInScreen start />;
  if (me.isDemo) {
    return (
      <StepShell title="Vamos começar o seu">
        <p>Você está vendo o exemplo. Para usar no seu negócio, saia dele e entre com o seu e-mail.</p>
        <BigButton onClick={() => void signOut()}>Sair do exemplo e começar</BigButton>
      </StepShell>
    );
  }
  if (modo === "completo") return <FullOnboarding email={me.email} />;
  if (active === undefined) return <AuthOpening />;
  if (!active) return <Questions />;
  const finished = comecar ? <GoToPosts /> : <Questions />;
  // Só o dono conecta contas: quem é da equipe não tem o que fazer neste caminho.
  if (active.role !== "dono") return finished;
  return <FirstPostFlow key={active.business._id} business={active.business} finished={finished} />;
}

function GoToPosts() {
  const router = useRouter();
  useEffect(() => router.replace("/estudio"), [router]);
  return <AuthOpening />;
}
