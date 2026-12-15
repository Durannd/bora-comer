import { base58Decode, base58Encode } from "@/convex/lib/solana";

/** Formatos diferentes que Phantom/Solflare usam para devolver signMessage. */
export type WalletSignature = Uint8Array | string | { signature?: Uint8Array | string };

export function signatureToBase58(value: WalletSignature | undefined): string | null {
  const raw = typeof value === "object" && value !== null && !(value instanceof Uint8Array) ? value.signature : value;
  if (typeof raw === "string" && raw.length >= 80 && raw.length <= 96 && base58Decode(raw)?.length === 64) return raw;
  if (raw instanceof Uint8Array && raw.length === 64) return base58Encode(raw);
  return null;
}

export type InjectedSolanaWallet = {
  connect?: () => Promise<{ publicKey?: { toString(): string } | string }>;
  signMessage?: (message: Uint8Array, encoding?: string) => Promise<WalletSignature>;
};

/** Carteira injetada por Phantom/Solflare no navegador ou no navegador interno do app. */
export function injectedSolanaWallet(): InjectedSolanaWallet | undefined {
  if (typeof window === "undefined") return undefined;
  const win = window as Window & {
    solana?: InjectedSolanaWallet;
    solflare?: InjectedSolanaWallet;
    phantom?: { solana?: InjectedSolanaWallet };
  };
  return win.solana ?? win.phantom?.solana ?? win.solflare;
}

/** Link universal para abrir uma página dentro do navegador da carteira no celular. */
export function walletBrowseUrl(wallet: "phantom" | "solflare", targetUrl: string): string {
  const target = new URL(targetUrl);
  if (target.protocol !== "https:" && !(target.protocol === "http:" && ["localhost", "127.0.0.1"].includes(target.hostname))) {
    throw new Error("wallet browse target must be a safe URL");
  }
  const encodedTarget = encodeURIComponent(targetUrl);
  const encodedRef = encodeURIComponent(target.origin);
  return wallet === "phantom"
    ? `https://phantom.com/ul/browse/${encodedTarget}?ref=${encodedRef}`
    : `https://solflare.com/ul/v1/browse/${encodedTarget}?ref=${encodedRef}`;
}
