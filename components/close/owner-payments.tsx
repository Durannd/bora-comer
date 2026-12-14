"use client";

import { useMutation, useQuery } from "convex/react";
import { Check, CheckCircle2, CircleDashed, Copy, Loader2, Unplug, Wallet } from "lucide-react";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { toast } from "sonner";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatDateTime } from "@/lib/agents";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

type Cluster = "mainnet" | "devnet";
type PaymentToken = "SOL" | "USDC";
type InjectedSolanaWallet = {
  connect?: () => Promise<{ publicKey?: { toString(): string } | string }>;
};

const subscribeToNothing = () => () => {};

function injectedSolanaWallet(): InjectedSolanaWallet | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { solana?: InjectedSolanaWallet }).solana;
}

function truncateAddress(address: string): string {
  return address.length <= 14 ? address : `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function OwnerPayments({ businessId }: { businessId: Id<"businesses"> }) {
  const settings = useQuery(api.close.settings, { businessId });
  const saveWallet = useMutation(api.close.saveWallet);
  const disconnectWallet = useMutation(api.close.disconnectWallet);
  const setStoreActive = useMutation(api.close.setStoreActive);
  const ensureStoreLink = useMutation(api.links.ensureStore);
  const hasInjectedWallet = useSyncExternalStore(
    subscribeToNothing,
    () => Boolean(injectedSolanaWallet()?.connect),
    () => false,
  );

  const [address, setAddress] = useState("");
  const [chosenCluster, setChosenCluster] = useState<Cluster | null>(null);
  const [chosenToken, setChosenToken] = useState<PaymentToken | null>(null);
  const [saving, setSaving] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [storeBusy, setStoreBusy] = useState(false);
  const [copiedStore, setCopiedStore] = useState(false);
  const [trackedLink, setTrackedLink] = useState<string | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const cluster = chosenCluster ?? settings?.wallet?.cluster ?? null;
  const paymentToken = chosenToken ?? settings?.wallet?.token ?? "USDC";

  async function saveManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!address.trim()) {
      toast.error("Cole o endereço público da carteira Solana.");
      return;
    }
    if (!cluster) {
      toast.error("Escolha devnet para teste ou mainnet para dinheiro real antes de salvar.");
      return;
    }
    setSaving(true);
    try {
      await saveWallet({ businessId, address: address.trim(), cluster, connectedBy: "manual", token: paymentToken });
      setAddress("");
      toast.success("Carteira salva. O pagamento vai direto para esse endereço público.");
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível salvar a carteira."));
    } finally {
      setSaving(false);
    }
  }

  async function connectInjectedWallet() {
    const provider = injectedSolanaWallet();
    if (!provider?.connect) {
      toast.error("Nenhuma carteira compatível apareceu neste navegador. Cole o endereço público abaixo.");
      return;
    }
    if (!cluster) {
      toast.error("Escolha devnet para teste ou mainnet para dinheiro real antes de conectar.");
      return;
    }
    setConnecting(true);
    try {
      const result = await provider.connect();
      const publicKey = typeof result.publicKey === "string" ? result.publicKey : result.publicKey?.toString();
      if (!publicKey) throw new Error("missing-public-key");
      await saveWallet({ businessId, address: publicKey, cluster, connectedBy: "wallet", token: paymentToken });
      toast.success("Carteira conectada sem pedir chave privada ou frase secreta.");
    } catch (error) {
      toast.error(errorMessage(error, "A carteira não autorizou a conexão. Nada foi salvo."));
    } finally {
      setConnecting(false);
    }
  }

  async function removeWallet() {
    setDisconnecting(true);
    try {
      await disconnectWallet({ businessId });
      setConfirmDisconnect(false);
      toast.success("Carteira desconectada. A loja pública foi fechada.");
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível desconectar agora."));
    } finally {
      setDisconnecting(false);
    }
  }

  async function changeStore(active: boolean) {
    setStoreBusy(true);
    try {
      await setStoreActive({ businessId, active });
      toast.success(active ? "Loja pública aberta." : "Loja pública fechada.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setStoreBusy(false);
    }
  }

  async function copyStoreUrl(path: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setCopiedStore(true);
      setTimeout(() => setCopiedStore(false), 1500);
      toast.success("Link da loja copiado.");
    } catch {
      toast.error("Não deu para copiar. Selecione o endereço e copie manualmente.");
    }
  }

  async function createTrackedStoreLink() {
    setLinkBusy(true);
    try {
      const link = await ensureStoreLink({ businessId });
      const url = `${window.location.origin}/r/${link.code}`;
      setTrackedLink(url);
      const copied = await navigator.clipboard.writeText(url).then(() => true).catch(() => false);
      toast.success(copied ? "Link rastreado da vitrine criado e copiado." : "Link rastreado da vitrine criado. Copie o endereço mostrado.");
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível criar o link rastreado."));
    } finally {
      setLinkBusy(false);
    }
  }

  const wallet = settings?.wallet ?? null;
  const storePath = settings ? `/loja/${settings.store.slug}` : null;
  const checklist = settings
    ? [
        { done: Boolean(settings.wallet), label: "Carteira Solana conectada" },
        { done: settings.catalogCount > 0, label: "Pelo menos um item no catálogo" },
        { done: settings.store.active, label: "Loja pública aberta" },
      ]
    : [];

  return (
    <Section
      title="Recebimento e loja"
      hint="Configure para onde o dinheiro vai e abra sua página pública de vendas. Sem custódia: o pagamento vai direto para a sua carteira."
    >
      {settings === undefined ? (
        <div className="grid gap-3" aria-busy="true">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 md:grid-cols-[1fr_280px]">
            <div className="rounded-xl border p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Carteira para receber</p>
                  {wallet ? (
                    <>
                      <p className="mt-1 flex flex-wrap items-center gap-2 font-medium break-all">
                        <Wallet className="text-ember size-4 shrink-0" aria-hidden="true" />
                        <span>{truncateAddress(wallet.address)}</span>
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[11px]",
                            wallet.cluster === "mainnet"
                              ? "border-red-200 bg-red-50 text-red-800"
                              : "border-sky-200 bg-sky-50 text-sky-800",
                          )}
                        >
                          {wallet.cluster === "mainnet" ? "Mainnet · dinheiro real" : "Devnet · teste"}
                        </span>
                        <span className="rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] text-stone-700">
                          Recebe em {wallet.token ?? "USDC"}
                        </span>
                      </p>
                      <p className="text-muted-foreground mt-1 text-xs">
                        {wallet.connectedBy === "wallet" ? "Conectada pela extensão" : "Endereço público colado manualmente"} · atualizada em{" "}
                        {formatDateTime(wallet.updatedAt)}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="mt-1 font-medium">Nenhuma carteira conectada</p>
                      <p className="text-muted-foreground mt-1 text-sm">
                        Conecte uma extensão compatível ou cole só o endereço público. Nunca pedimos chave privada nem frase secreta.
                      </p>
                    </>
                  )}
                </div>
                {wallet &&
                  (confirmDisconnect ? (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="destructive" disabled={disconnecting} onClick={removeWallet}>
                        {disconnecting ? <Loader2 className="animate-spin" /> : <Unplug />} Confirmar
                      </Button>
                      <Button size="sm" variant="outline" disabled={disconnecting} onClick={() => setConfirmDisconnect(false)}>
                        Manter
                      </Button>
                    </div>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setConfirmDisconnect(true)}>
                      <Unplug /> Desconectar
                    </Button>
                  ))}
              </div>
            </div>

            <div className="rounded-xl border p-4">
              <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Checklist de abertura</p>
              <ol className="mt-2 space-y-2">
                {checklist.map((item) => (
                  <li key={item.label} className="flex items-center gap-2 text-sm">
                    {item.done ? (
                      <CheckCircle2 className="text-basil size-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <CircleDashed className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                    )}
                    <span className={item.done ? "" : "text-muted-foreground"}>{item.label}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>

          <div className="rounded-xl border p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">Loja pública</p>
                <p className="text-muted-foreground mt-0.5 text-sm">
                  {settings.store.active
                    ? "Aberta: clientes já podem entrar pelo link."
                    : "Fechada: o link fica pronto, mas não vende até você abrir."}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground text-xs">{settings.store.active ? "Aberta" : "Fechada"}</span>
                <Switch
                  checked={settings.store.active}
                  disabled={storeBusy}
                  onCheckedChange={(active) => void changeStore(active)}
                  aria-label="Abrir ou fechar a loja pública"
                />
              </div>
            </div>
            {storePath && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-stone-50 p-2">
                <code className="min-w-0 flex-1 truncate rounded bg-white px-2 py-1 text-xs">{storePath}</code>
                <Button size="sm" variant="outline" className="bg-white" onClick={() => void copyStoreUrl(storePath)}>
                  {copiedStore ? <Check /> : <Copy />} Copiar link
                </Button>
              </div>
            )}
            <div className="mt-3 rounded-lg border border-dashed p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium">Link rastreado para campanha</p>
                  <p className="text-muted-foreground text-xs">Use nos posts e na bio: o clique entra nas estatísticas e a venda volta atribuída ao link.</p>
                </div>
                <Button size="sm" variant="outline" className="bg-white" disabled={linkBusy} onClick={() => void createTrackedStoreLink()}>
                  {linkBusy ? <Loader2 className="animate-spin" /> : <Copy />} Gerar e copiar
                </Button>
              </div>
              {trackedLink && <code className="mt-2 block truncate rounded bg-white px-2 py-1 text-xs">{trackedLink}</code>}
            </div>
          </div>

          <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 text-sm">
            <p className="font-medium text-sky-950">Devnet ou mainnet?</p>
            <ul className="mt-2 space-y-1.5 text-sky-950/85">
              <li>
                <b>Devnet</b> é o ambiente de treino: as moedas não têm valor real. Use para testar o fluxo sem risco.
              </li>
              <li>
                <b>Mainnet</b> é o ambiente real: o cliente paga no ativo escolhido e a transferência vai direto para o endereço configurado.
              </li>
            </ul>
            <p className="mt-2 text-xs text-sky-950/75">
              O endereço público serve só para receber. Se alguém pedir chave privada ou frase secreta em nome deste produto, não informe.
            </p>
          </div>

          <div className="rounded-xl border p-4">
            <p className="font-medium">{wallet ? "Trocar carteira" : "Conectar carteira"}</p>
            <p className="text-muted-foreground mt-0.5 text-sm">Escolha a rede antes de conectar ou salvar.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Rede Solana">
              {(
                [
                  ["devnet", "Devnet", "Treino sem dinheiro real"],
                  ["mainnet", "Mainnet", "Pagamentos reais em SOL ou USDC"],
                ] as const
              ).map(([value, label, description]) => (
                <label
                  key={value}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors",
                    cluster === value ? "border-ember bg-ember-soft/50" : "bg-white hover:border-stone-300",
                  )}
                >
                  <input
                    type="radio"
                    name="cluster-solana"
                    value={value}
                    checked={cluster === value}
                    onChange={() => setChosenCluster(value)}
                    className="accent-ember mt-1"
                  />
                  <span>
                    <span className="block text-sm font-medium">{label}</span>
                    <span className="text-muted-foreground text-xs">{description}</span>
                  </span>
                </label>
              ))}
            </div>

            <p className="mt-4 text-sm font-medium">Ativo de recebimento</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Ativo de recebimento Solana">
              {(
                [
                  ["USDC", "USDC", "Recomendado: valor estável em dólar"],
                  ["SOL", "SOL", "Nativo da Solana; preço varia"],
                ] as const
              ).map(([value, label, description]) => (
                <label
                  key={value}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors",
                    paymentToken === value ? "border-ember bg-ember-soft/50" : "bg-white hover:border-stone-300",
                  )}
                >
                  <input
                    type="radio"
                    name="token-solana"
                    value={value}
                    checked={paymentToken === value}
                    onChange={() => setChosenToken(value)}
                    className="accent-ember mt-1"
                  />
                  <span>
                    <span className="block text-sm font-medium">{label}</span>
                    <span className="text-muted-foreground text-xs">{description}</span>
                  </span>
                </label>
              ))}
            </div>
            {paymentToken === "SOL" && (
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                SOL muda de preço. O checkout trava a cotação no momento do pedido, mas o valor em reais depois do recebimento pode subir ou cair.
              </p>
            )}

            {hasInjectedWallet ? (
              <Button className="bg-ember hover:bg-ember/90 mt-4 text-white max-md:min-h-11" disabled={connecting} onClick={() => void connectInjectedWallet()}>
                {connecting ? <Loader2 className="animate-spin" /> : <Wallet />} Conectar carteira em um clique
              </Button>
            ) : (
              <p className="text-muted-foreground mt-4 rounded-lg bg-stone-50 p-3 text-sm">
                Nenhuma carteira compatível apareceu neste navegador. Sem problema: cole abaixo o endereço público da carteira que recebe os
                pagamentos.
              </p>
            )}

            <form className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]" onSubmit={(event) => void saveManual(event)}>
              <label>
                <span className="text-muted-foreground mb-1 block text-xs">Endereço público Solana</span>
                <Input
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  placeholder="Ex.: 9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpU1z7yCk8Pr"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <Button type="submit" variant="outline" className="self-end max-md:min-h-11" disabled={saving}>
                {saving ? <Loader2 className="animate-spin" /> : <Check />} Salvar endereço
              </Button>
            </form>
          </div>
        </div>
      )}
    </Section>
  );
}
