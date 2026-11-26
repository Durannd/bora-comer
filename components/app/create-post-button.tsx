"use client";

import { useAction } from "convex/react";
import { Loader2, WandSparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

export function CreatePostButton({
  businessId,
  trendId,
  insightId,
  label = "Criar post com a Nina",
  size = "sm",
}: {
  businessId: Id<"businesses">;
  trendId?: Id<"trends">;
  insightId?: Id<"insights">;
  label?: string;
  size?: "sm" | "default";
}) {
  const create = useAction(api.nina.createPost);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size={size}
      className="bg-ember hover:bg-ember/90 text-white"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await create({ businessId, trendId, insightId });
          toast.success("Roteiro pronto para aprovação no Estúdio");
          router.push("/estudio");
        } catch (error) {
          toast.error((error as Error).message.replace(/^.*Uncaught Error: /, "").split("\n")[0]);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <WandSparkles />} {busy ? "Nina roteirizando…" : label}
    </Button>
  );
}
