"use client";

import { AppShell } from "@/components/app/app-shell";
import { OfficeSection } from "@/components/app/office-section";
import { WorkSaved } from "@/components/app/work-saved";

export function AgentesPage() {
  return (
    <AppShell title="Agentes de IA" subtitle="O que cada agente de IA faz por você e o que já fez.">
      {(business) => (
        <div className="space-y-6">
          <WorkSaved businessId={business._id} />
          <OfficeSection businessId={business._id} />
        </div>
      )}
    </AppShell>
  );
}
