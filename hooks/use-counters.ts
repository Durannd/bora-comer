"use client";

import { useQuery } from "convex/react";
import { useMemo } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { approvedReplies, needsYou, praiseToApprove, trendCounts } from "@/lib/counters";

/**
 * Contadores compartilhados entre telas, calculados das mesmas queries (o Convex reaproveita a assinatura).
 * `undefined` enquanto carrega.
 */
export function useCounters(businessId: Id<"businesses">) {
  const signals = useQuery(api.signals.list, { businessId });
  const trends = useQuery(api.trends.list, { businessId });
  const saved = useQuery(api.impact.workSaved, { businessId });
  return useMemo(
    () => ({
      replies:
        signals === undefined
          ? undefined
          : {
              needsYou: needsYou(signals).length,
              praiseToApprove: praiseToApprove(signals).length,
              approved: approvedReplies(signals).length,
              total: signals.length,
            },
      trends: trends === undefined ? undefined : trendCounts(trends),
      savedMinutes: saved === undefined ? undefined : saved.totalMinutes,
    }),
    [signals, trends, saved],
  );
}
