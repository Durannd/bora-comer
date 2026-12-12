// Entrega o vídeo ou a imagem do render local (lib/render/local.ts). Só existe em desenvolvimento: em
// produção responde 404. O nome precisa ter o formato exato que o render gera (lib/render/local-files.ts).
import { readFile } from "node:fs/promises";
import { localFile } from "@/lib/render/local-files";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  if (process.env.NODE_ENV !== "production") {
    const file = localFile((await params).file);
    const data = file && (await readFile(/*turbopackIgnore: true*/ file.path).catch(() => null));
    if (data) return new Response(new Uint8Array(data), { headers: { "Content-Type": file.contentType, "Cache-Control": "no-store" } });
  }
  return new Response("não encontrado", { status: 404 });
}
