"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/** Negócio ativo. Na demo é o restaurante fictício "Bora Comer". */
export function useBusiness() {
  return useQuery(api.businesses.bySlug, {});
}
