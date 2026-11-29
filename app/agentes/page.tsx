"use client";

import { AppShell } from "@/components/app/app-shell";
import { OfficeSection } from "@/components/app/office-section";
import { WorkSaved } from "@/components/app/work-saved";

export default function AgentesPage() {
  return (
    <AppShell title="Agentes" subtitle="Quem é quem na sua equipe de IA, o que cada um está fazendo agora e o que já fez.">
      {(business) => (
        <div className="space-y-6">
          <WorkSaved businessId={business._id} />
          <OfficeSection businessId={business._id} />
        </div>
      )}
    </AppShell>
  );
}
