"use client";

import { AppShell } from "@/components/app/app-shell";
import { CopilotChat } from "@/components/copilot/copilot-chat";

export default function CopilotoPage() {
  return (
    <AppShell title="Copiloto" subtitle="Pergunte do seu jeito. O Boca consulta seus dados e só muda algo com a sua confirmação.">
      {(business) => <CopilotChat key={business._id} businessId={business._id} />}
    </AppShell>
  );
}
