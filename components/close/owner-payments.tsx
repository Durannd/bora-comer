"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { Check, CheckCircle2, CircleDashed, Copy, Loader2, Unplug, Wallet } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { toast } from "sonner";
import { RoleNote } from "@/components/app/role-note";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { validateSolanaPublicKey, walletDirectMessage } from "@/convex/lib/solana";
import { injectedSolanaWallet, signatureToBase58 } from "@/lib/solana-wallet";
import type { StoreMode } from "@/convex/lib/storefront";
import { formatDateTime } from "@/lib/agents";
import { errorMessage } from "@/lib/errors";
import { useCan } from "@/hooks/use-business";
import { useMinutesLeft, useQr } from "@/hooks/use-telegram-link";
import { cn } from "@/lib/utils";

type Cluster = "mainnet" | "devnet";
type PaymentToken = "SOL" | "USDC";
const subscribeToNothing = () => () => {};

function mobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function truncateAddress(address: string): string {
  return address.length <= 14 ? address : `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function OwnerPayments({ businessId }: { businessId: Id<"businesses"> }) {
  const settings = useQuery(api.close.settings, { businessId });
  const telegramStatus = useQuery(api.telegram.linkStatus, { businessId });
  const saveWallet = useMutation(api.close.saveWallet);
  const saveWalletSigned = useAction(api.close.saveWalletSigned);
  const disconnectWallet = useMutation(api.close.disconnectWallet);
  const setStoreActive = useMutation(api.close.setStoreActive);
  const saveStoreMode = useMutation(api.close.saveStoreMode);
  const createWalletLinkMutation = useMutation(api.close.createWalletLink);
  const canManageWallet = useCan("integracoes_gerir");
  const canEditCatalog = useCan("catalogo_editar");
  const ensureStoreLink = useMutation(api.links.ensureStore);
  const hasInjectedWallet = useSyncExternalStore(
    subscribeToNothing,
    () => Boolean(injectedSolanaWallet()?.connect),
    () => false,
  );
  const mobile = useSyncExternalStore(
    subscribeToNothing,
    () => mobileBrowser(),
    () => false,
  );
  const [address, setAddress] = useState("");
  const [addressError, setAddressError] = useState<string | null>(null);
  const [chosenCluster, setChosenCluster] = useState<Cluster | null>(null);
  const [chosenToken, setChosenToken] = useState<PaymentToken | null>(null);
  const [saving, setSaving] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [storeBusy, setStoreBusy] = useState(false);
  const [modeBusy, setModeBusy] = useState<StoreMode | null>(null);
  const [walletLink, setWalletLink] = useState<{ url: string; expiresAt: number } | null>(null);
  const [walletLinkBusy, setWalletLinkBusy] = useState(false);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const [trackedLink, setTrackedLink] = useState<string | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const [showOptionalWallet, setShowOptionalWallet] = useState(false);
  const walletLinkQr = useQr(walletLink && !mobile ? walletLink.url : null);
  const walletLinkMinutes = useMinutesLeft(walletLink?.expiresAt ?? null);

  const cluster = chosenCluster ?? settings?.wallet?.cluster ?? "devnet";
  const paymentToken = chosenToken ?? settings?.wallet?.token ?? "USDC";

  async function saveManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = address.trim();
    if (!trimmed) {
      toast.error("Cole o endereço público da carteira.");
      return;
    }
    if (!validateSolanaPublicKey(trimmed).valid) {
      setAddressError("Esse endereço não parece válido. Copie de novo na carteira.");
      toast.error("Confira o endereço copiado.");
      return;
    }
    setSaving(true);
    try {
      await saveWallet({ businessId, address: trimmed, cluster, connectedBy: "manual", token: paymentToken });
      setAddress("");
      setAddressError(null);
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
    setConnecting(true);
    try {
      if (!provider.signMessage) throw new Error("missing-sign-message");
      const result = await provider.connect();
      const publicKey = typeof result.publicKey === "string" ? result.publicKey : result.publicKey?.toString();
      if (!publicKey || !validateSolanaPublicKey(publicKey).valid) throw new Error("missing-public-key");
      const signedAt = Date.now();
      const signed = await provider.signMessage(new TextEncoder().encode(walletDirectMessage(String(businessId), publicKey, signedAt)), "utf8");
      const signature = signatureToBase58(signed);
      if (!signature) throw new Error("invalid-signature");
      await saveWalletSigned({ businessId, address: publicKey, cluster, token: paymentToken, signature, signedAt });
      toast.success("Carteira conectada com assinatura. Nenhum valor foi enviado.");
    } catch (error) {
      const fallback = error instanceof Error && error.message === "missing-sign-message"
        ? "Esta carteira não permite provar o endereço por assinatura. Use o link para celular ou cole o endereço público no avançado."
        : "A carteira não autorizou a conexão. Nada foi salvo.";
      toast.error(errorMessage(error, fallback));
    } finally {
      setConnecting(false);
    }
  }

  async function removeWallet() {
    setDisconnecting(true);
    try {
      await disconnectWallet({ businessId });
      setConfirmDisconnect(false);
      toast.success(mode === "venda" ? "Carteira desconectada. A página pública foi fechada." : "Carteira desconectada. Sua página continua aberta sem cobrança online.");
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível desconectar agora."));
    } finally {
      setDisconnecting(false);
    }
  }

  async function createMobileWalletLink() {
    setWalletLinkBusy(true);
    try {
      const created = await createWalletLinkMutation({ businessId, cluster, token: paymentToken });
      setWalletLink({ url: `${window.location.origin}/carteira/${created.code}`, expiresAt: created.expiresAt });
      toast.success("Link de conexão criado. Ele vale uma vez só.");
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível criar o link agora."));
    } finally {
      setWalletLinkBusy(false);
    }
  }

  async function chooseMode(mode: StoreMode) {
    setModeBusy(mode);
    try {
      await saveStoreMode({ businessId, mode });
      toast.success(mode === "venda" ? "Modo de venda ativado. Confira o checklist e abra a página quando estiver pronto." : "Modo vitrine ativado. Sua página mostra informações, sem cobrança online.");
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível mudar o modo agora."));
    } finally {
      setModeBusy(null);
    }
  }

  async function changeStore(active: boolean) {
    setStoreBusy(true);
    try {
      await setStoreActive({ businessId, active });
      toast.success(active ? "Página pública aberta." : "Página pública fechada.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setStoreBusy(false);
    }
  }

  async function copyStoreUrl(path: string, key: string, label: string) {
    try {
      await navigator.clipboard.writeText(path.startsWith("https://") ? path : `${window.location.origin}${path}`);
      setCopiedLink(key);
      setTimeout(() => setCopiedLink((current) => (current === key ? null : current)), 1500);
      toast.success(`${label} copiado.`);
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
  const storePath = settings ? `/loja/${encodeURIComponent(settings.store.slug)}` : null;
  const agentPath = settings ? `/agente/${encodeURIComponent(settings.store.slug)}` : null;
  const telegramAgentUrl =
    settings && telegramStatus?.botUsername && /^[A-Za-z0-9_-]{1,57}$/.test(settings.store.slug)
      ? `https://t.me/${telegramStatus.botUsername}?start=agente_${encodeURIComponent(settings.store.slug)}`
      : null;
  const mode: StoreMode = settings?.store.mode ?? "venda";
  const checklist = settings
    ? mode === "venda"
      ? [
          { done: Boolean(settings.wallet), label: "Carteira para receber conectada", href: "#carteira" },
          { done: settings.catalogCount > 0, label: "Pelo menos um item no catálogo", href: "#catalogo" },
          { done: settings.store.active, label: "Página pública aberta", href: "#pagina-publica" },
        ]
      : [
          { done: settings.hasPublicInfo, label: "Cardápio ou informações da casa cadastrados", href: "/configuracoes#conhecimento" },
          { done: settings.store.active, label: "Página pública aberta", href: "#pagina-publica" },
        ]
    : [];

  return (
    <Section
      title="Recebimento e página"
      hint="Escolha se sua página vende online ou só informa. Quando vender, o pagamento vai direto para sua conta, sem passar pelo Ravi."
    >
      {settings === undefined ? (
        <div className="grid gap-3" aria-busy="true">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="rounded-xl border p-4">
            <p className="font-medium">Como os clientes usam sua página</p>
            <p className="text-muted-foreground mt-0.5 text-sm">Escolha uma opção. Dá para mudar depois sem perder o catálogo.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {(
                [
                  ["venda", "Vender online", "Catálogo, pagamento e comprovante. Precisa conectar uma carteira."],
                  ["vitrine", "Só mostrar informações", "Cardápio, horário, endereço e contato. Sem pagamento online e sem carteira."],
                ] as const
              ).map(([value, label, description]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  disabled={modeBusy !== null || !canEditCatalog}
                  onClick={() => void chooseMode(value)}
                  className={cn(
                    "min-h-11 rounded-xl border p-3 text-left transition focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60",
                    mode === value ? "border-ember bg-ember-soft/50" : "bg-white hover:border-stone-300",
                  )}
                >
                  <span className="flex items-center justify-between gap-2 text-sm font-medium">
                    {label}
                    {modeBusy === value && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                  </span>
                  <span className="text-muted-foreground mt-1 block text-xs">{description}</span>
                </button>
              ))}
            </div>
            {!canEditCatalog && <RoleNote cap="catalogo_editar" className="mt-3" />}
            {mode === "vitrine" && (
              <p className="text-muted-foreground mt-3 text-xs">
                Complete horário, endereço e contato em{" "}
                <Link href="/configuracoes#conhecimento" className="text-foreground font-medium underline underline-offset-2">
                  Informações que o cliente pergunta
                </Link>
                . O assistente público responde só o que estiver confirmado ali.
              </p>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-[1fr_280px]">
            <div id="carteira" className="rounded-xl border p-4 scroll-mt-24">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Carteira para receber {mode === "vitrine" ? "(opcional)" : ""}</p>
                  {!canManageWallet && <RoleNote cap="integracoes_gerir" className="mt-2" />}
                  {wallet ? (
                    <>
                      <p className="mt-1 flex flex-wrap items-center gap-2 font-medium break-all">
                        <Wallet className="text-ember size-4 shrink-0" aria-hidden="true" />
                        <span>{truncateAddress(wallet.address)}</span>
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[11px]",
                            wallet.cluster === "mainnet"
                              ? "border-amber-200 bg-amber-50 text-amber-900"
                              : "border-sky-200 bg-sky-50 text-sky-800",
                          )}
                        >
                          {wallet.cluster === "mainnet" ? "Real · pagamento de verdade" : "Teste · sem dinheiro real"}
                        </span>
                        <span className="rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] text-stone-700">
                          Recebe em {wallet.token ?? "USDC"}
                        </span>
                      </p>
                      <p className="text-muted-foreground mt-1 text-xs">
                        {wallet.connectedBy === "wallet" ? "Conectada com assinatura" : "Endereço registrado manualmente; confirme que é seu"} · atualização em{" "}
                        {formatDateTime(wallet.updatedAt)}
                      </p>
                      <details className="mt-1 text-xs">
                        <summary className="text-muted-foreground flex min-h-11 cursor-pointer items-center underline underline-offset-2">Ver endereço completo</summary>
                        <code className="bg-muted mt-1 block break-all rounded-md p-2 text-[11px]">{wallet.address}</code>
                      </details>
                    </>
                  ) : (
                    <>
                      <p className="mt-1 font-medium">Nenhuma carteira conectada</p>
                      <p className="text-muted-foreground mt-1 text-sm">
                        {mode === "vitrine"
                          ? "No modo vitrine não há cobrança online. Você só precisa disso se voltar a vender pela página."
                          : "Conecte uma extensão compatível ou cole só o endereço público. Nunca pedimos chave privada nem frase secreta."}
                      </p>
                    </>
                  )}
                </div>
                {wallet && canManageWallet &&
                  (confirmDisconnect ? (
                    <div className="max-w-64 space-y-2">
                      <p className="text-xs text-red-800">{mode === "venda" ? "Isso fecha sua página pública até você conectar outra carteira e abrir de novo." : "No modo vitrine sua página continua aberta; ela já não cobra online."}</p>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="destructive" disabled={disconnecting} onClick={removeWallet}>
                          {disconnecting ? <Loader2 className="animate-spin" /> : <Unplug />} Confirmar
                        </Button>
                        <Button size="sm" variant="outline" disabled={disconnecting} onClick={() => setConfirmDisconnect(false)}>
                          Manter
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setConfirmDisconnect(true)}>
                      <Unplug /> Desconectar
                    </Button>
                  ))}
              </div>
            </div>

            <div className="rounded-xl border p-4">
              <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Checklist da página</p>
              <ol className="mt-2 space-y-2">
                {checklist.map((item) => (
                  <li key={item.label} className="flex items-center gap-2 text-sm">
                    {item.done ? (
                      <CheckCircle2 className="text-basil size-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <CircleDashed className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                    )}
                    {item.href && !item.done ? (
                      <Link href={item.href} className="touch-hit font-medium underline underline-offset-2">
                        {item.label}
                      </Link>
                    ) : (
                      <span className={item.done ? "" : "text-muted-foreground"}>{item.label}</span>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          </div>

          <div id="pagina-publica" className="rounded-xl border p-4 scroll-mt-24">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">Página pública</p>
                <p className="text-muted-foreground mt-0.5 text-sm">
                  {settings.store.active
                    ? "Aberta: clientes já podem entrar pelo link."
                    : mode === "venda"
                      ? "Fechada: o link fica pronto, mas não vende até você abrir."
                      : "Fechada: o link fica pronto, mas não aparece para clientes até você abrir."}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground text-xs">{settings.store.active ? "Aberta" : "Fechada"}</span>
                <Switch
                  checked={settings.store.active}
                  disabled={storeBusy || !canManageWallet}
                  onCheckedChange={(active) => void changeStore(active)}
                  aria-label="Abrir ou fechar a página pública"
                />
              </div>
            </div>
            {!canManageWallet && <RoleNote cap="integracoes_gerir" className="mt-2" />}
            {storePath && (
              <div className="mt-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-stone-50 p-2">
                  <code className="min-w-0 flex-1 truncate rounded bg-white px-2 py-1 text-xs">{storePath}</code>
                  <Button size="sm" variant="outline" className="bg-white" onClick={() => void copyStoreUrl(storePath, "loja", "Link da loja")}>
                    {copiedLink === "loja" ? <Check /> : <Copy />} Copiar link
                  </Button>
                </div>
                {agentPath && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg bg-stone-50 p-2">
                    <code className="min-w-0 flex-1 truncate rounded bg-white px-2 py-1 text-xs">{agentPath}</code>
                    <Button size="sm" variant="outline" className="bg-white" onClick={() => void copyStoreUrl(agentPath, "agente", "Link do agente")}>
                      {copiedLink === "agente" ? <Check /> : <Copy />} Copiar link do agente
                    </Button>
                  </div>
                )}
                {telegramAgentUrl && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg bg-stone-50 p-2">
                    <code className="min-w-0 flex-1 truncate rounded bg-white px-2 py-1 text-xs">{telegramAgentUrl}</code>
                    <Button size="sm" variant="outline" className="bg-white" onClick={() => void copyStoreUrl(telegramAgentUrl, "telegram-agente", "Link do agente no Telegram")}>
                      {copiedLink === "telegram-agente" ? <Check /> : <Copy />} Copiar link do Telegram
                    </Button>
                  </div>
                )}
                <p className="text-muted-foreground text-xs">
                  O link do agente leva o cliente direto para a conversa com a loja, sem passar pela vitrine. No Telegram, ele abre o mesmo agente dentro do bot oficial e o pagamento continua na página segura de checkout.
                </p>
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

          {mode === "venda" && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 text-sm">
              <p className="font-medium text-sky-950">Teste ou pagamento real?</p>
            <ul className="mt-2 space-y-1.5 text-sky-950/85">
              <li>
                <b>Teste</b> é o ambiente de treino: as moedas não têm valor real. Use para conhecer o fluxo sem risco.
              </li>
              <li>
                <b>Real</b> é o ambiente de pagamento: o cliente paga e a transferência vai direto para a conta configurada.
              </li>
            </ul>
              <p className="mt-2 text-xs text-sky-950/75">
                O endereço público serve só para receber. Se alguém pedir chave privada ou frase secreta em nome deste produto, não informe.
              </p>
            </div>
          )}

          {mode === "vitrine" && !wallet && !showOptionalWallet ? (
            <div className="rounded-xl border border-dashed p-4">
              <p className="font-medium">Carteira para receber</p>
              <p className="text-muted-foreground mt-1 text-sm">No modo vitrine não há cobrança online. Você só precisa disto se pretende vender depois.</p>
              <Button type="button" variant="outline" className="mt-3 bg-white" disabled={!canManageWallet} onClick={() => setShowOptionalWallet(true)}>
                <Wallet /> Preparar venda online
              </Button>
            </div>
          ) : (
          <div className="rounded-xl border p-4">
            <p className="font-medium">{wallet ? "Trocar carteira" : mode === "vitrine" ? "Conectar carteira (opcional)" : "Conectar carteira"}</p>
            {mode === "vitrine" && <p className="text-muted-foreground mt-1 text-xs">Não há cobrança agora; ela só será usada se você ativar a venda online.</p>}
            <p className="text-muted-foreground mt-0.5 text-sm">
              O pagamento online usa carteira digital; não é Pix. O jeito recomendado já vem marcado: <b>teste</b> e <b>dólar digital</b>.
            </p>
            <details className="mt-3 rounded-xl border border-dashed bg-white/70 p-3">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium sm:min-h-8">Opções de recebimento</summary>
              <p className="text-muted-foreground mt-2 text-xs">Troque só quando quiser cobrar de verdade ou receber em SOL. Para treinar, pode fechar aqui e seguir para o botão de conexão.</p>

              <p className="mt-4 text-sm font-medium">Ambiente</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Ambiente de pagamento">
                {(
                  [
                    ["devnet", "Teste", "Treino sem dinheiro real"],
                    ["mainnet", "Real", "Pagamentos de verdade"],
                  ] as const
                ).map(([value, label, description]) => (
                  <label
                    key={value}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border p-3 transition-colors",
                      canManageWallet ? "cursor-pointer" : "cursor-not-allowed opacity-70",
                      cluster === value ? "border-ember bg-ember-soft/50" : "bg-white hover:border-stone-300",
                    )}
                  >
                    <input
                      type="radio"
                      name="cluster-solana"
                      value={value}
                      checked={cluster === value}
                      onChange={() => setChosenCluster(value)}
                      disabled={!canManageWallet}
                      className="accent-ember mt-1"
                    />
                    <span>
                      <span className="block text-sm font-medium">{label}</span>
                      <span className="text-muted-foreground text-xs">{description}</span>
                    </span>
                  </label>
                ))}
              </div>

              <p className="mt-4 text-sm font-medium">Como receber</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Como receber">
                {(
                  [
                    ["USDC", "Dólar digital (USDC)", "Feito para acompanhar o dólar; recomendado"],
                    ["SOL", "Solana (SOL)", "Valor pode subir ou cair"],
                  ] as const
                ).map(([value, label, description]) => (
                  <label
                    key={value}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border p-3 transition-colors",
                      canManageWallet ? "cursor-pointer" : "cursor-not-allowed opacity-70",
                      paymentToken === value ? "border-ember bg-ember-soft/50" : "bg-white hover:border-stone-300",
                    )}
                  >
                    <input
                      type="radio"
                      name="token-solana"
                      value={value}
                      checked={paymentToken === value}
                      onChange={() => setChosenToken(value)}
                      disabled={!canManageWallet}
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
                  SOL muda de preço. O valor em SOL fica fixo por alguns minutos depois que o pedido é criado; depois do recebimento, o valor em reais pode subir ou cair.
                </p>
              )}
            </details>

            {hasInjectedWallet ? (
              <Button className="bg-ember hover:bg-ember/90 mt-4 text-white max-md:min-h-11" disabled={connecting || !canManageWallet} onClick={() => void connectInjectedWallet()}>
                {connecting ? <Loader2 className="animate-spin" /> : <Wallet />} {cluster === "devnet" ? "Conectar carteira de teste em um clique" : "Conectar carteira real em um clique"}
              </Button>
            ) : (
              <div className="text-muted-foreground mt-4 rounded-lg bg-stone-50 p-3 text-sm">
                <p>Nenhuma carteira apareceu neste navegador. O jeito mais fácil é conectar pelo celular com o link abaixo.</p>
              </div>
            )}

            <div className="mt-5 border-t pt-4">
              <p className="text-sm font-medium">Conectar pelo celular</p>
              <p className="text-muted-foreground mt-1 text-xs">Crie um link de uso único e não compartilhe: quem autorizar define para onde as vendas vão. A carteira só assina uma mensagem; nenhum valor é enviado.</p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <Button type="button" variant="outline" className="bg-white max-md:min-h-11" disabled={walletLinkBusy || !canManageWallet} onClick={() => void createMobileWalletLink()}>
                  {walletLinkBusy ? <Loader2 className="animate-spin" /> : <Wallet />} {cluster === "devnet" ? "Criar link de teste para celular" : "Criar link real para celular"}
                </Button>
                {walletLink && mobile && walletLinkMinutes !== 0 && (
                  <Button asChild className="bg-ember hover:bg-ember/90 text-white max-md:min-h-11">
                    <a href={walletLink.url}>Abrir link agora</a>
                  </Button>
                )}
              </div>
              {walletLink && !mobile && walletLinkMinutes !== 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-4 rounded-xl border bg-stone-50 p-3">
                  {walletLinkQr ? (
                    // eslint-disable-next-line @next/next/no-img-element -- data URL gerada no navegador
                    <img src={walletLinkQr} alt="QR para conectar a carteira pelo celular" width={136} height={136} className="rounded-lg border bg-white p-1" />
                  ) : (
                    <div className="bg-muted size-[136px] animate-pulse rounded-lg" />
                  )}
                  <div className="min-w-0 flex-1 text-sm">
                    <p>Aponte a câmera do celular e escolha sua carteira na página que abrir. O link vale {walletLinkMinutes} min e funciona uma vez só.</p>
                    <a href={walletLink.url} className="text-ember mt-2 inline-block break-all text-xs underline underline-offset-2" target="_blank" rel="noreferrer">
                      Abrir link de conexão
                    </a>
                  </div>
                </div>
              )}
              {walletLink && walletLinkMinutes === 0 && <p className="text-muted-foreground mt-3 text-xs">Este link venceu. Crie outro.</p>}
              {walletLink && mobile && walletLinkMinutes !== 0 && <p className="text-muted-foreground mt-2 text-xs">O link vale {walletLinkMinutes} min e funciona uma vez só.</p>}
            </div>

            <details className="mt-4 rounded-xl border border-dashed p-3">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium sm:min-h-8">Avançado: colar endereço público</summary>
              <p className="text-muted-foreground mt-2 text-xs">No Phantom ou na Solflare, toque em Receber, copie o endereço público e cole aqui. Nunca use chave privada nem frase secreta.</p>
              <form className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]" onSubmit={(event) => void saveManual(event)}>
                <label>
                  <span className="text-muted-foreground mb-1 block text-xs">Endereço público para receber</span>
                  <Input
                    value={address}
                    onChange={(event) => {
                      setAddress(event.target.value);
                      setAddressError(null);
                    }}
                    onBlur={() => {
                      const value = address.trim();
                      if (value && !validateSolanaPublicKey(value).valid) setAddressError("Esse endereço não parece válido. Copie de novo na carteira.");
                    }}
                    placeholder="Ex.: 9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpU1z7yCk8Pr"
                    disabled={!canManageWallet}
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={Boolean(addressError)}
                  />
                  {addressError && <span className="mt-1 block text-xs text-red-700">{addressError}</span>}
                </label>
                <Button type="submit" variant="outline" className="self-end max-md:min-h-11" disabled={saving}>
                  {saving ? <Loader2 className="animate-spin" /> : <Check />} Salvar endereço
                </Button>
              </form>
            </details>
          </div>
          )}
        </div>
      )}
    </Section>
  );
}
