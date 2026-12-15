"use client";

import { CheckCircle2, Loader2, ShieldCheck, Wallet } from "lucide-react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { base58Encode, validateSolanaPublicKey, walletLinkMessage } from "@/convex/lib/solana";

type Preview = {
  businessName: string;
  cluster: "mainnet" | "devnet";
  token: "SOL" | "USDC";
  expiresAt: number;
};

type WalletSignature = Uint8Array | string | { signature?: Uint8Array | string };
type InjectedSolanaWallet = {
  connect?: () => Promise<{ publicKey?: { toString(): string } | string }>;
  signMessage?: (message: Uint8Array, encoding?: string) => Promise<WalletSignature>;
};

function signatureToBase58(value: WalletSignature | undefined): string | null {
  const raw = typeof value === "object" && value !== null && !(value instanceof Uint8Array) ? value.signature : value;
  if (typeof raw === "string" && raw.length >= 80 && raw.length <= 96) return raw;
  if (raw instanceof Uint8Array && raw.length === 64) return base58Encode(raw);
  return null;
}

const subscribeToNothing = () => () => {};

function injectedSolanaWallet(): InjectedSolanaWallet | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { solana?: InjectedSolanaWallet }).solana;
}

function phantomBrowseUrl(): string {
  if (typeof window === "undefined") return "#";
  const target = encodeURIComponent(window.location.href);
  const ref = encodeURIComponent(window.location.origin);
  return `https://phantom.com/ul/browse/${target}?ref=${ref}`;
}

function isPreview(value: unknown): value is Preview {
  const candidate = value as Partial<Preview> | null;
  return Boolean(
    candidate &&
      typeof candidate.businessName === "string" &&
      (candidate.cluster === "mainnet" || candidate.cluster === "devnet") &&
      (candidate.token === "SOL" || candidate.token === "USDC") &&
      typeof candidate.expiresAt === "number",
  );
}

/** Página pública de uso único: conecta só o endereço público, sem login e sem pedir segredo da carteira. */
export default function WalletConnectClient({ code }: { code: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [connectedAddress, setConnectedAddress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasWallet = useSyncExternalStore(
    subscribeToNothing,
    () => Boolean(injectedSolanaWallet()?.connect),
    () => false,
  );

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/close/wallet-link?code=${encodeURIComponent(code)}`, { cache: "no-store" })
      .then(async (response) => (response.ok ? ((await response.json()) as unknown) : null))
      .then((body) => {
        if (!cancelled) setPreview(isPreview(body) ? body : null);
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  const connect = useCallback(async () => {
    setError(null);
    const provider = injectedSolanaWallet();
    if (!provider?.connect) {
      setError("Esta página precisa abrir dentro da carteira para conectar em um clique.");
      return;
    }
    setConnecting(true);
    try {
      if (!provider.signMessage) throw new Error("missing-sign-message");
      const result = await provider.connect();
      const publicKey = typeof result.publicKey === "string" ? result.publicKey : result.publicKey?.toString();
      if (!publicKey || !validateSolanaPublicKey(publicKey).valid) throw new Error("invalid-public-key");
      const signed = await provider.signMessage(new TextEncoder().encode(walletLinkMessage(code, publicKey)), "utf8");
      const signature = signatureToBase58(signed);
      if (!signature) throw new Error("invalid-signature");
      const response = await fetch("/api/close/wallet-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, address: publicKey, signature }),
      });
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(body?.error ?? "Este link expirou ou já foi usado. Gere outro na tela de vendas.");
      setConnectedAddress(publicKey);
    } catch (cause) {
      setError(cause instanceof Error && !["invalid-public-key", "invalid-signature", "missing-sign-message"].includes(cause.message) ? cause.message : "A carteira não autorizou a conexão. Nada foi salvo.");
    } finally {
      setConnecting(false);
    }
  }, [code]);

  return (
    <main className="bg-background text-foreground flex min-h-dvh items-center justify-center px-4 py-8">
      <section className="bg-card w-full max-w-md rounded-3xl border p-6 text-center shadow-sm" aria-labelledby="conectar-carteira-titulo">
        <span className="bg-ember-soft text-ember mx-auto grid size-14 place-items-center rounded-3xl" aria-hidden="true">
          <Wallet className="size-7" />
        </span>
        {loading ? (
          <>
            <h1 id="conectar-carteira-titulo" className="font-display mt-4 text-3xl tracking-tight">Abrindo conexão…</h1>
            <div className="mx-auto mt-5 space-y-2" aria-hidden="true">
              <div className="bg-muted h-3 w-2/3 animate-pulse rounded-full" />
              <div className="bg-muted mx-auto h-3 w-1/2 animate-pulse rounded-full" />
            </div>
          </>
        ) : connectedAddress ? (
          <>
            <span className="text-basil mx-auto mt-4 grid size-12 place-items-center rounded-full bg-emerald-50" aria-hidden="true">
              <CheckCircle2 className="size-7" />
            </span>
            <h1 id="conectar-carteira-titulo" className="font-display mt-3 text-3xl tracking-tight">Carteira conectada</h1>
            <p className="text-muted-foreground mt-3 text-sm leading-relaxed">
              O endereço público foi salvo em {preview?.businessName ?? "sua loja"}. Pode voltar para o Ravi; esta página não serve mais.
            </p>
          </>
        ) : preview ? (
          <>
            <h1 id="conectar-carteira-titulo" className="font-display mt-4 text-3xl tracking-tight">Conectar carteira</h1>
            <p className="text-muted-foreground mt-3 text-sm leading-relaxed">
              Conecte o endereço público que vai receber as vendas de <b>{preview.businessName}</b>. A carteira vai pedir uma assinatura só para provar que ele é seu; isso não envia dinheiro. Nunca pedimos chave privada nem frase secreta.
            </p>
            <div className="mt-4 rounded-2xl border bg-secondary/60 p-3 text-sm">
              <p><b>Ambiente:</b> {preview.cluster === "mainnet" ? "Real" : "Teste sem dinheiro real"}</p>
              <p className="mt-1"><b>Recebimento:</b> {preview.token}</p>
            </div>
            {hasWallet ? (
              <Button className="bg-ember hover:bg-ember/90 mt-5 h-12 w-full rounded-2xl text-base text-white" disabled={connecting} onClick={() => void connect()}>
                {connecting ? <Loader2 className="animate-spin" /> : <Wallet />} Autorizar e conectar
              </Button>
            ) : (
              <div className="mt-5 space-y-3">
                <Button asChild className="bg-ember hover:bg-ember/90 h-12 w-full rounded-2xl text-base text-white">
                  <a href={phantomBrowseUrl()}>
                    <Wallet /> Abrir dentro da Phantom
                  </a>
                </Button>
                <p className="text-muted-foreground text-xs leading-relaxed">
                  A página reabre dentro da Phantom. Se não abrir, copie o endereço desta página e cole no navegador da sua carteira. Lá, toque em autorizar: só o endereço público é compartilhado.
                </p>
              </div>
            )}
            {error && (
              <p className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-950" role="alert">
                {error}
              </p>
            )}
            <p className="mt-4 flex items-start gap-2 text-left text-xs leading-relaxed text-muted-foreground">
              <ShieldCheck className="text-basil mt-0.5 size-4 shrink-0" aria-hidden="true" />
              Este link vale uma vez só e por poucos minutos. A assinatura não é uma transação. Se alguém pedir sua frase secreta, feche a página.
            </p>
          </>
        ) : (
          <>
            <h1 id="conectar-carteira-titulo" className="font-display mt-4 text-3xl tracking-tight">Link expirado</h1>
            <p className="text-muted-foreground mt-3 text-sm leading-relaxed">
              Este link já foi usado ou perdeu a validade. Gere outro na tela Vendas do Ravi.
            </p>
          </>
        )}
      </section>
    </main>
  );
}
