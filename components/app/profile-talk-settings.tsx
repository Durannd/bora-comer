"use client";

import { useMutation, useQuery } from "convex/react";
import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ProfileTalk, type SavePayload } from "@/components/app/profile-talk";
import { RoleNote } from "@/components/app/role-note";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { useCan } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";

/** Ajustes → "Atualizar o perfil conversando": o mesmo entrevistador do cadastro, partindo do que já existe. */
export function ProfileTalkSettings({ business }: { business: Doc<"businesses"> }) {
  const router = useRouter();
  const say = useRaviVoice();
  const canEdit = useCan("negocio_editar");
  const initial = useQuery(api.onboarding.profileOf, { businessId: business._id });
  const save = useMutation(api.onboarding.saveProfile);

  if (!canEdit) return <RoleNote cap="negocio_editar" />;
  if (initial === undefined) {
    return (
      <div className="text-muted-foreground flex items-center gap-2 py-10 text-sm" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Abrindo o seu cartão…
      </div>
    );
  }

  const back = () => router.replace("/configuracoes");
  const onSave = async ({ state, placeId, mapsUrl, pending, rejectedPlaceIds }: SavePayload) => {
    const res = await save({
      businessId: business._id,
      profile: state.profile,
      pending,
      rejectedPlaceIds,
      ...(placeId ? { placeId } : {}),
      ...(mapsUrl ? { mapsUrl } : {}),
    });
    toast.success(
      res.pending
        ? "Perfil atualizado. O que está a confirmar fica guardado, fora dos posts, até você confirmar"
        : say("Perfil atualizado. Os agentes já usam na próxima tarefa", "Pronto, dados atualizados."),
    );
    back();
  };

  return <ProfileTalk mode="ajustes" businessId={business._id} initial={initial} onSave={onSave} onFallback={back} onCancel={back} />;
}
