import type { PaymentCluster } from "./close-types";

export function explorerTxUrl(signature: string, cluster: PaymentCluster): string {
  const base = `https://explorer.solana.com/tx/${encodeURIComponent(signature)}`;
  return cluster === "devnet" ? `${base}?cluster=devnet` : base;
}
