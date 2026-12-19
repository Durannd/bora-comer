"use client";

import { AppShell } from "@/components/app/app-shell";
import { CopilotChat } from "@/components/copilot/copilot-chat";
import { useRaviVoice } from "@/hooks/use-ravi-voice";

export default function CopilotoPage() {
  const say = useRaviVoice();
  return (
    <AppShell
      title={say("Assistente", "Falar com o Ravi")}
      subtitle="Pergunte sobre o seu negócio do seu jeito. Mudanças pedem a sua confirmação."
    >
      {(business) => <CopilotChat key={business._id} businessId={business._id} />}
    </AppShell>
  );
}
