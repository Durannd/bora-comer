"use client";

import { AppShell } from "@/components/app/app-shell";
import { OwnerCatalog } from "@/components/close/owner-catalog";
import { OwnerPayments } from "@/components/close/owner-payments";
import { OwnerSales } from "@/components/close/owner-sales";
import { StorefrontAppearance } from "@/components/close/storefront-appearance";

export default function VendasPage() {
  return (
    <AppShell
      title="Vendas"
      subtitle="Cadastre o que vende, gere um link de pagamento e receba direto na sua conta."
    >
      {(business) => (
        <div key={business._id} className="space-y-6">
          <OwnerPayments businessId={business._id} />
          <StorefrontAppearance businessId={business._id} />
          <div id="catalogo" className="scroll-mt-24">
            <OwnerCatalog businessId={business._id} />
          </div>
          <OwnerSales businessId={business._id} />
        </div>
      )}
    </AppShell>
  );
}
