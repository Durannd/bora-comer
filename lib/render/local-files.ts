// Arquivos do render local (só desenvolvimento): nomes aceitos e caminho no disco. Sem nome livre:
// só passa o formato que o próprio render gera, então "../", barra ou caminho absoluto nunca chegam ao disco.
import path from "node:path";

const STAMP = String.raw`\d{13}-[0-9a-f]{8}`;
const FILE = new RegExp(String.raw`^(?:reel-${STAMP}\.mp4|slides-${STAMP}-\d{1,2}\.jpg)$`);
const JOB = new RegExp(`^local-(${STAMP})$`);

/** Pasta ignorada pelo git, na raiz do projeto. */
export const localDir = () => path.join(/*turbopackIgnore: true*/ process.cwd(), ".render-local");

export const localJobId = (stamp: string) => `local-${stamp}`;

/** Carimbo de um id de render local; null se o id não é deste provedor. */
export const localJobStamp = (id: string): string | null => JOB.exec(id)?.[1] ?? null;

/** Caminho e tipo de um arquivo pronto, ou null se o nome não é um dos que o render gera. */
export function localFile(name: string, dir = localDir()): { path: string; contentType: string } | null {
  if (!FILE.test(name)) return null;
  return { path: path.join(/*turbopackIgnore: true*/ dir, name), contentType: name.endsWith(".mp4") ? "video/mp4" : "image/jpeg" };
}
