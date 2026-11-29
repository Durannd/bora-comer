"use client";

// Extras do Reel no Estúdio (marca, QR do CTA, personagem com voz): a mesma montagem do render no
// servidor, para o preview e o MP4 no navegador saírem iguais. Post que não é Reel não consulta nada.
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import type { ReelExtras } from "@/convex/lib/render";

const EMPTY: ReelExtras = {};

export function useReelExtras(post: Pick<Doc<"posts">, "_id" | "businessId" | "format">): ReelExtras {
  const extras = useQuery(api.nina.reelExtras, post.format === "reel" ? { businessId: post.businessId, postId: post._id } : "skip");
  return extras ?? EMPTY;
}
