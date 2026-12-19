// O que o dono viu na prévia, em poucos caracteres: o botão de aprovar leva este valor e só aprova se o post
// ainda for o mesmo (lib/whatsapp.replyId). Puro.
import type { Doc } from "../_generated/dataModel";
import { publishTextOf } from "./instagram";
import { hashKey } from "./promiseGuard";

export type ShownPost = Pick<Doc<"posts">, "title" | "format" | "hook" | "takes" | "caption" | "hashtags" | "cta" | "slides" | "look" | "aspect" | "render">;

/** Legenda, textos, mídias, título, estilo e o vídeo pronto. Os JPEGs ficam de fora: são só o desenho dos slides. */
export const shownKey = (p: ShownPost): string =>
  hashKey(
    JSON.stringify([
      p.title,
      p.format,
      publishTextOf(p),
      p.hook,
      p.cta.text,
      p.takes.map((t) => [t.mediaId, t.start, t.end, t.overlay]),
      (p.slides ?? []).map((s) => [s.mediaId ?? "", s.layers.map((l) => ("mediaId" in l ? l.mediaId : ""))]),
      p.look?.id ?? "",
      p.look?.arte?.semente ?? 0,
      p.aspect ?? "",
      p.render.status === "pronto" ? (p.render.url ?? "") : "",
    ]),
  );

/** O post mudou depois do que foi mostrado? Botão antigo, sem o valor: vale se o post nunca foi editado. */
export const changedSinceShown = (p: ShownPost & Pick<Doc<"posts">, "editedAt">, seen: string | undefined): boolean =>
  seen === undefined ? p.editedAt !== undefined : seen !== shownKey(p);
