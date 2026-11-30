// Prepara o arquivo no navegador antes de subir para a galeria: tipo certo, foto grande ou HEIC
// recomprimida em JPEG (o Safari decodifica HEIC; os outros navegadores caem na mensagem de HEIC).
import { UserError } from "@/lib/errors";
import { COMPRESS_ABOVE_BYTES, fileProblem, isHeic, MAX_IMAGE_SIDE, mediaMime } from "@/convex/lib/gallery";

export type PreparedFile = { blob: Blob; name: string; type: string };

async function toJpeg(file: File): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.86));
  } catch {
    return null;
  }
}

/** Arquivo pronto para subir, ou erro com o motivo que o dono entende. */
export async function prepareMedia(file: File): Promise<PreparedFile> {
  const type = mediaMime(file.name, file.type);
  const heic = isHeic(type);
  if (type.startsWith("image/") && !type.includes("gif") && (heic || file.size > COMPRESS_ABOVE_BYTES)) {
    const jpeg = await toJpeg(file);
    if (jpeg) return { blob: jpeg, name: file.name.replace(/\.[a-z0-9]+$/i, "") + ".jpg", type: "image/jpeg" };
  }
  const problem = fileProblem(type, file.size);
  if (problem) throw new UserError(problem);
  return { blob: file, name: file.name, type };
}

export async function videoDuration(file: Blob): Promise<number | undefined> {
  return new Promise((resolve) => {
    const el = document.createElement("video");
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      resolve(Number.isFinite(el.duration) ? el.duration : undefined);
      URL.revokeObjectURL(el.src);
    };
    el.onerror = () => resolve(undefined);
    el.src = URL.createObjectURL(file);
  });
}
