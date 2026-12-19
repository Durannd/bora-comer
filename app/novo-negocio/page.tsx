"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { use, useEffect } from "react";
import { AuthOpening, AuthRecovery } from "@/components/app/auth-boot";
import { SemPlano } from "@/components/app/planos";
import { FullOnboarding } from "@/components/app/onboarding-full";
import { SignInScreen } from "@/components/app/sign-in-screen";
import { FirstPostFlow } from "@/components/first-post/flow";
import { Questions } from "@/components/first-post/questions";
import { BigButton, StepShell } from "@/components/first-post/shell";
import { api } from "@/convex/_generated/api";
import { useAuthBoot } from "@/hooks/use-auth-boot";
import { useMembership, useSemPlano } from "@/hooks/use-business";

type Search = { modo?: string | string[]; outro?: string | string[] };

/**
 * Do "Começar agora" ao primeiro post: e-mail, código, três perguntas, plano, Telegram, Instagram, foto e post.
 * Cada tela é uma decisão, e o passo sai do estado do servidor. Nada de dado de exemplo.
 * Quem já tem negócio e terminou vai para Posts: entrar de novo por aqui não pode parecer conta nova.
 * O plano vem depois das três perguntas: elas não gastam IA, e o acesso é do negócio, que precisa existir.
 * `?outro=1` (o link "Cadastrar outro negócio" do app) cadastra mais um. `?modo=completo`: o cadastro de antes.
 */
export default function NovoNegocioPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { modo, outro } = use(searchParams);
  const boot = useAuthBoot();
  const me = useQuery(api.tenancy.me, boot.isAuthenticated ? {} : "skip");
  const active = useMembership();
  const semPlano = useSemPlano(active);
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
  // O cadastro conversado usa IA antes de o negócio existir: com planos ligados, vale só o caminho curto.
  if (modo === "completo" && !me.exigePlano) return <FullOnboarding email={me.email} />;
  if (active === undefined) return <AuthOpening />;
  if (!active) return <Questions />;
  // Quem é da equipe de um negócio parado ainda pode cadastrar o próprio.
  if (semPlano && !(outro && active.role !== "dono")) return <SemPlano key={active.business._id} membership={active} />;
  const finished = outro ? <Questions /> : <GoToPosts />;
  // Só o dono conecta contas: quem é da equipe não tem o que fazer neste caminho.
  if (active.role !== "dono") return finished;
  return <FirstPostFlow key={active.business._id} business={active.business} finished={finished} />;
}

function GoToPosts() {
  const router = useRouter();
  useEffect(() => router.replace("/estudio"), [router]);
  return <AuthOpening />;
}
