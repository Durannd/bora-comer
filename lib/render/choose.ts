// Quem executa o render. Em produção é SEMPRE o Vercel Sandbox. Em desenvolvimento, ele também é usado quando
// o Blob e o snapshot estão configurados; sem eles, o render roda na própria máquina (lib/render/local.ts).
// O teste de NODE_ENV fica em volta do import para o provedor local nem entrar no build de produção.
import { localJobStamp } from "./local-files";
import type { RenderProvider } from "./provider";
import { vercelProvider } from "./vercel";

export async function chooseProvider(): Promise<RenderProvider> {
  if (process.env.NODE_ENV !== "production") {
    if (await vercelProvider.health()) return (await import("./local")).localProvider;
  }
  return vercelProvider;
}

/** O andamento é consultado em quem criou o job. */
export async function providerOfJob(id: string): Promise<RenderProvider> {
  if (process.env.NODE_ENV !== "production") {
    if (localJobStamp(id)) return (await import("./local")).localProvider;
  }
  return vercelProvider;
}
