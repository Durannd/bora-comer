"use client";

import { useMutation } from "convex/react";
import { X } from "lucide-react";
import { useRef, useState } from "react";
import { AvisoDeErro, type Falha } from "@/components/app/aviso-de-erro";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { entenderErro, UserError } from "@/lib/errors";
import { prepareMedia, videoDuration } from "./prepare-media";

/** Arquivo ainda no navegador: subindo, ou falhou antes de virar mídia (com o arquivo para tentar de novo). */
export type LocalUpload = { id: number; name: string; state: "enviando" | "falhou"; falha?: Falha; file: File };

/** Envio de fotos e vídeos, um por vez (o servidor enfileira a leitura de cada um). `onChegou`: a cada arquivo guardado. */
export function useUpload(businessId: Id<"businesses">, onChegou: (mediaId: Id<"media">, file: File) => void) {
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  const create = useMutation(api.media.create);
  const [locals, setLocals] = useState<LocalUpload[]>([]);
  const seq = useRef(0);
  const drop = (id: number) => setLocals((l) => l.filter((u) => u.id !== id));

  async function sendOne(file: File, id: number) {
    setLocals((l) => l.map((u) => (u.id === id ? { ...u, state: "enviando" } : u)));
    try {
      const prepared = await prepareMedia(file);
      const url = await generateUploadUrl();
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": prepared.type }, body: prepared.blob });
      if (!res.ok) throw new UserError("Não consegui receber o arquivo agora. Tente de novo.");
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      const durationSec = prepared.type.startsWith("video/") ? await videoDuration(prepared.blob) : undefined;
      onChegou(await create({ businessId, storageId, filename: prepared.name, contentType: prepared.type, durationSec }), file);
      drop(id);
    } catch (error) {
      const problema = entenderErro(error, "Não consegui receber o arquivo agora. Tente de novo.");
      setLocals((l) => l.map((u) => (u.id === id ? { ...u, state: "falhou", falha: { ...problema, seguidas: (u.falha?.seguidas ?? 0) + (problema.tipo === "internet" ? 0 : 1) } } : u)));
    }
  }

  async function upload(files: FileList | File[] | null) {
    if (!files?.length) return;
    const batch = [...files].map((file) => ({ id: ++seq.current, name: file.name, state: "enviando" as const, file }));
    setLocals((l) => [...batch, ...l]);
    for (const u of batch) await sendOne(u.file, u.id);
  }

  return { locals, uploading: locals.filter((u) => u.state === "enviando").length, upload, retry: (u: LocalUpload) => sendOne(u.file, u.id), dismiss: drop };
}

/** Cada arquivo que não subiu, com a saída certa: tentar de novo, escolher outro ou tirar da lista. */
export function FalhasDeEnvio({ envio, onOutra }: { envio: ReturnType<typeof useUpload>; onOutra: () => void }) {
  return envio.locals.map(
    (u) =>
      u.state === "falhou" &&
      u.falha && (
        <AvisoDeErro key={u.id} falha={u.falha} assunto="mandar uma foto" guardado={`Arquivo: ${u.name}`} onTentar={() => void envio.retry(u)}>
          <div className="flex flex-wrap gap-2">
            {u.falha.tipo === "foto" && (
              <Button
                type="button"
                variant="outline"
                className="bg-background min-h-12 flex-1 text-base"
                onClick={() => {
                  envio.dismiss(u.id);
                  onOutra();
                }}
              >
                Escolher outra
              </Button>
            )}
            <Button type="button" variant="ghost" className="min-h-12 text-base" onClick={() => envio.dismiss(u.id)}>
              <X aria-hidden="true" /> Tirar da lista
            </Button>
          </div>
        </AvisoDeErro>
      ),
  );
}
