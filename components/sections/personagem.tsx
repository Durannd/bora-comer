"use client";

import dynamic from "next/dynamic";
import { AppShell } from "@/components/app/app-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { hasFeature } from "@/convex/lib/features";
import { PersonagemNoPremium } from "@/components/app/planos";
import { recursoDoPlano } from "@/convex/lib/planos";
import { useBusiness, useMembership } from "@/hooks/use-business";

// Criador do personagem (three.js): só baixa quando a aba abre.
const CharacterCreator = dynamic(() => import("@/components/character/creator"), {
  ssr: false,
  loading: () => <Skeleton className="h-[60dvh] rounded-3xl" />,
});

// Negócio simples (`identidade` desligada): escolher um pronto, dar o nome e usar.
const SimpleCharacter = dynamic(() => import("@/components/character/simple"), {
  ssr: false,
  loading: () => <Skeleton className="h-[60dvh] rounded-3xl" />,
});

/** Estúdio → Personagem: o influencer digital do negócio (criador 3D, voz e aparições). */
export function PersonagemPage() {
  const current = useBusiness();
  const liberado = recursoDoPlano(useMembership()?.acesso.emVigor ?? null, "personagem").liberado;
  // Na versão simples, a frase que explica vem grande, dentro da tela.
  const simple = Boolean(current) && !hasFeature(current, "identidade");
  return (
    // Sem o botão flutuante do copiloto: ele cobria o "Salvar" da barra fixa do criador.
    <AppShell title="Personagem" subtitle={simple ? undefined : "Um personagem que apresenta o seu negócio nas redes sem você precisar gravar."} noLauncher>
      {(business) => (!liberado ? <PersonagemNoPremium /> : hasFeature(business, "identidade") ? <CharacterCreator business={business} /> : <SimpleCharacter key={business._id} business={business} />)}
    </AppShell>
  );
}
