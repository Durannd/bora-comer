import { base58Encode } from "@/convex/lib/solana";

/** Formatos diferentes que Phantom/Solflare usam para devolver signMessage. */
export type WalletSignature = Uint8Array | string | { signature?: Uint8Array | string };

export function signatureToBase58(value: WalletSignature | undefined): string | null {
  const raw = typeof value === "object" && value !== null && !(value instanceof Uint8Array) ? value.signature : value;
  if (typeof raw === "string" && raw.length >= 80 && raw.length <= 96) return raw;
  if (raw instanceof Uint8Array && raw.length === 64) return base58Encode(raw);
  return null;
}
