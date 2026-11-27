"use client";

import { useMutation, useQuery } from "convex/react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Section } from "@/components/app/ui-bits";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getAdminToken } from "@/lib/admin-token";

/** Liga/desliga a publicação automática no Instagram real (padrão: desligada). */
export function AutoPublishToggle({ businessId }: { businessId: Id<"businesses"> }) {
  const data = useQuery(api.instagram.latest, { businessId });
  const setAutoPublish = useMutation(api.instagram.setAutoPublish);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const on = Boolean(data?.autoPublish);

  async function toggle() {
    setBusy(true);
    try {
      await setAutoPublish({ businessId, enabled: !on, adminToken: getAdminToken() });
      toast.success(!on ? "Publicação automática ligada" : "Publicação automática desligada");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Publicação automática" hint="Só vale para o Instagram conectado. Sem conexão, a publicação é simulada.">
      <div className="flex items-start gap-3">
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Publicação automática no Instagram"
          disabled={busy || data === undefined}
          onClick={toggle}
          className={`touch-hit relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-basil" : "bg-stone-300"}`}
        >
          <span
            className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`}
          />
        </button>
        <label htmlFor={id} className="text-sm">
          <span className="font-medium">{on ? "Ligada" : "Desligada"}</span>
          <span className="text-muted-foreground block text-xs">
            {on
              ? "Posts que você aprovar vão para o Instagram sozinhos no horário agendado."
              : "Posts aprovados ficam agendados; no horário, você clica em “Publicar agora” no Estúdio."}{" "}
            Antes de publicar, a trava de promessas sempre roda: oferta que não está cadastrada bloqueia o post e volta para sua aprovação.
            {data && !data.connected && " Instagram ainda não conectado."}
          </span>
        </label>
      </div>
    </Section>
  );
}
