"use client";

import dynamic from "next/dynamic";
import { AppShell } from "@/components/app/app-shell";
import { Skeleton } from "@/components/ui/skeleton";

// Criador do personagem (three.js): só baixa quando a aba abre.
const CharacterCreator = dynamic(() => import("@/components/character/creator"), {
  ssr: false,
  loading: () => <Skeleton className="h-[60dvh] rounded-3xl" />,
});

/** Estúdio → Personagem: o influencer digital do negócio (criador 3D, voz e aparições). */
export function PersonagemPage() {
  return (
    // Sem o botão flutuante do copiloto: ele cobria o "Salvar" da barra fixa do criador.
    <AppShell
      title="Personagem"
      subtitle="A cara e a voz do seu negócio nas redes, aparecendo todo dia sem você precisar gravar."
      noLauncher
    >
      {(business) => <CharacterCreator business={business} />}
    </AppShell>
  );
}
