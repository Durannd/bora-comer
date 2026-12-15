import { describe, expect, it } from "vitest";
import { base58Encode } from "../convex/lib/solana";
import { signatureToBase58 } from "../lib/solana-wallet";

describe("assinatura da carteira injetada", () => {
  it("aceita bytes, objeto com bytes e base58 já serializado", () => {
    const bytes = new Uint8Array(64).fill(7);
    const encoded = base58Encode(bytes);
    expect(signatureToBase58(bytes)).toBe(encoded);
    expect(signatureToBase58({ signature: bytes })).toBe(encoded);
    expect(signatureToBase58(encoded)).toBe(encoded);
  });

  it("rejeita formatos que não são uma assinatura ed25519 de 64 bytes", () => {
    expect(signatureToBase58(undefined)).toBeNull();
    expect(signatureToBase58(new Uint8Array(63))).toBeNull();
    expect(signatureToBase58({})).toBeNull();
    expect(signatureToBase58("curta")).toBeNull();
  });
});
