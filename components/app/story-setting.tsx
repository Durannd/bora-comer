"use client";

import { useMutation } from "convex/react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { useCan } from "@/hooks/use-business";
import { errorMessage } from "@/lib/errors";

/** Ajustes: "Publicar também nos stories" (ligada por padrão). */
export function StorySetting({ business }: { business: Doc<"businesses"> }) {
  const setEnabled = useMutation(api.stories.setEnabled);
  const canPublish = useCan("conteudo_publicar");
  const [busy, setBusy] = useState(false);
  const id = useId();
  if (business.isDemo) return null;
  return (
    <div className="flex items-start gap-3 text-sm">
      <Switch
        id={id}
        className="mt-1"
        checked={business.publishStories !== false}
        disabled={busy || !canPublish}
        onCheckedChange={(enabled) => {
          setBusy(true);
          void setEnabled({ businessId: business._id, enabled })
            .then(() => toast.success(enabled ? "Os próximos posts podem ir também para os stories." : "Pronto, só publico no seu perfil."))
            .catch((e) => toast.error(errorMessage(e)))
            .finally(() => setBusy(false));
        }}
      />
      <label htmlFor={id}>
        <span className="font-medium">Publicar também nos stories</span>
        <span className="text-muted-foreground block">
          Depois que o post sai, o Ravi escolhe a hora e publica um story dele. Você vê isso antes de aprovar e pode tirar em cada post. Não conta no limite do
          plano. Os stories que você pede sozinhos não dependem desta chave.
        </span>
      </label>
    </div>
  );
}
