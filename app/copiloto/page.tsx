"use client";

import { AppShell } from "@/components/app/app-shell";
import { CopilotChat } from "@/components/copilot/copilot-chat";

export default function CopilotoPage() {
  return (
    <AppShell title="Assistente" subtitle="Pergunte sobre o seu negócio do seu jeito. Mudanças pedem a sua confirmação.">
      {(business) => <CopilotChat key={business._id} businessId={business._id} />}
    </AppShell>
  );
}
