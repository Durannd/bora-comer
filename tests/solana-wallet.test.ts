import { describe, expect, it } from "vitest";
import { base58Encode } from "../convex/lib/solana";
import { signatureToBase58, walletBrowseUrl } from "../lib/solana-wallet";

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
    expect(signatureToBase58("0".repeat(88))).toBeNull();
  });
});

describe("links de abertura dentro da carteira", () => {
  it("monta os links universais da Phantom e da Solflare com URL e origem codificadas", () => {
    const target = "https://ravi-social.vercel.app/carteira/abc123?x=1";
    const encodedTarget = encodeURIComponent(target);
    const encodedRef = encodeURIComponent("https://ravi-social.vercel.app");
    expect(walletBrowseUrl("phantom", target)).toBe(`https://phantom.com/ul/browse/${encodedTarget}?ref=${encodedRef}`);
    expect(walletBrowseUrl("solflare", target)).toBe(`https://solflare.com/ul/v1/browse/${encodedTarget}?ref=${encodedRef}`);
  });

  it("rejeita destino fora de http/https", () => {
    expect(() => walletBrowseUrl("phantom", "javascript:alert(1)")).toThrow();
  });
});
