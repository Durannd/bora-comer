"use client";

// Vitrine pública da loja: sistema de templates de cardápio (balcão, editorial, vitrine)
// com a marca saneada aplicada em variáveis CSS e movimento nativo. A mecânica de checkout
// é exatamente a de sempre: um item, quantidade, total ou sinal, nome e contato opcionais,
// POST em /api/close/checkout e redirect para a tela do pedido. Sem carrinho multiitem.
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties, type FormEvent } from "react";
import { readBuyerSessionToken, rememberBuyerSession, rememberOrderContext } from "@/components/close/buyer-chat";
import type { CheckoutCreateInput, CheckoutCreateResult, PublicCatalogItem, PublicStore } from "@/lib/close-types";
import {
  ensureBrandFonts,
  fontsCssVars,
  paletteCssVars,
  parseStorefrontPreview,
  resolveMotion,
  resolveStorefrontFonts,
  resolveStorefrontPalette,
  resolveTemplate,
  type StorefrontBrandInput,
  type StorefrontPreview,
} from "@/lib/storefront-theme";
import { isPurchasable, maxQuantityFor, type StorefrontController } from "./sf-shared";
import { TemplateBalcao } from "./template-balcao";
import { TemplateEditorial } from "./template-editorial";
import { TemplateVitrine } from "./template-vitrine";

function attributionFromCurrentUrl(): Pick<CheckoutCreateInput, "utmSource" | "utmMedium" | "utmCampaign" | "linkCode"> {
  if (typeof window === "undefined") return {};
  const params = new URLSearchParams(window.location.search);
  const read = (key: "utm_source" | "utm_medium" | "utm_campaign") => {
    const value = params.get(key)?.trim();
    return value ? value.slice(0, 160) : undefined;
  };
  const ref = params.get("ref")?.trim();
  return { utmSource: read("utm_source"), utmMedium: read("utm_medium"), utmCampaign: read("utm_campaign"), linkCode: ref ? ref.slice(0, 24) : undefined };
}

function isCheckoutResult(value: unknown): value is CheckoutCreateResult {
  return Boolean(value && typeof value === "object" && typeof (value as { ok?: unknown }).ok === "boolean");
}

function errorFromBody(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const message = (value as { error?: unknown }).error;
  return typeof message === "string" && message.trim() ? message : null;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Estado do pedido de item único, compartilhado pelos três templates. */
function useStorefrontController(store: PublicStore): StorefrontController {
  const router = useRouter();
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [chargeType, setChargeType] = useState<"total" | "sinal">("total");
  const [buyerName, setBuyerName] = useState("");
  const [buyerContact, setBuyerContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const selected = store.items.find((item) => item.id === selectedItemId && isPurchasable(item)) ?? null;
  const quantityMax = selected ? maxQuantityFor(selected) : 20;
  const unitPriceCents = selected?.priceCents ?? 0;
  const totalCents = unitPriceCents * quantity;
  const depositPerUnitCents =
    selected?.depositCents && selected.depositCents > 0 && selected.depositCents < unitPriceCents ? selected.depositCents : undefined;
  const depositCents = depositPerUnitCents ? depositPerUnitCents * quantity : undefined;
  const chargeNowCents = chargeType === "sinal" && depositCents ? depositCents : totalCents;

  function chooseItem(item: PublicCatalogItem) {
    if (!isPurchasable(item)) return;
    // Nada de salto automático: no estreito a barra inferior confirma a seleção e leva
    // ao formulário; no largo o painel já está à vista. Trocar de item não custa rolagem.
    setSelectedItemId(item.id);
    setQuantity(1);
    setChargeType("total");
    setCheckoutError(null);
  }

  function setQuantitySafe(value: number) {
    const next = Number.isFinite(value) ? Math.floor(value) : 1;
    setQuantity(Math.min(quantityMax, Math.max(1, next)));
  }

  function goToCheckout() {
    const panel = document.getElementById("finalizar-pedido");
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    panel?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    panel?.focus({ preventScroll: true });
  }

  async function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    if (store.preview) {
      setCheckoutError("Prévia: o pagamento fica desligado. Abra a página pública quando estiver pronto para receber pedidos.");
      return;
    }
    setBusy(true);
    setCheckoutError(null);

    try {
      const sessionBefore = readBuyerSessionToken(store.business.slug);
      const payload: CheckoutCreateInput = {
        slug: store.business.slug,
        itemId: selected.id,
        quantity,
        chargeType: depositCents ? chargeType : "total",
        buyerName: buyerName.trim() || undefined,
        buyerContact: buyerContact.trim() || undefined,
        sessionToken: sessionBefore ?? undefined,
        sourceChannel: "loja",
        ...attributionFromCurrentUrl(),
      };
      const response = await fetch("/api/close/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await readJson(response);
      if (!response.ok) throw new Error(errorFromBody(body) ?? "Não foi possível preparar o pagamento agora. Tente de novo em instantes.");
      if (!isCheckoutResult(body) || !body.ok || !body.order?.code) {
        throw new Error(errorFromBody(body) ?? "Não foi possível preparar o pagamento agora.");
      }

      const tokenToKeep = body.sessionToken ?? sessionBefore;
      if (tokenToKeep) rememberBuyerSession(store.business.slug, tokenToKeep);
      rememberOrderContext(body.order.code, { slug: store.business.slug, sessionToken: tokenToKeep ?? undefined });
      router.push(`/checkout/${encodeURIComponent(body.order.code)}`);
    } catch (cause) {
      setCheckoutError(cause instanceof Error && cause.message ? cause.message : "Não foi possível preparar o pagamento agora.");
      setBusy(false);
    }
  }

  return {
    selected,
    quantity,
    quantityMax,
    chargeType,
    buyerName,
    buyerContact,
    busy,
    checkoutError,
    unitPriceCents,
    totalCents,
    depositCents,
    chargeNowCents,
    chooseItem,
    setQuantitySafe,
    setChargeType,
    setBuyerName,
    setBuyerContact,
    submitCheckout,
    goToCheckout,
  };
}

/** Marca efetiva: a da loja com a sobreposição da prévia por hash, quando existe. */
function mergeBrand(store: PublicStore, preview: StorefrontPreview): StorefrontBrandInput {
  const base = store.brand;
  const colors = preview.brand?.colors;
  return {
    colors: {
      primary: colors?.primary ?? base?.colors?.primary,
      secondary: colors?.secondary ?? base?.colors?.secondary,
      accent: colors?.accent ?? base?.colors?.accent,
      background: colors?.background ?? base?.colors?.background,
      text: colors?.text ?? base?.colors?.text,
    },
    fonts: preview.brand?.fonts ?? base?.fonts ?? undefined,
    logoUrl: base?.logoUrl,
  };
}

function subscribeHash(callback: () => void): () => void {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

function hashSnapshot(): string {
  return window.location.hash;
}

function hashServerSnapshot(): string {
  return "";
}

export default function StorefrontClient({ store }: { store: PublicStore }) {
  const controller = useStorefrontController(store);

  // Prévia por hash (#template=vitrine&primary=aa3300...): só existe no navegador e entra
  // depois da hidratação via useSyncExternalStore. Serve para comparar templates e marcas
  // na loja real sem tocar o backend.
  const hash = useSyncExternalStore(subscribeHash, hashSnapshot, hashServerSnapshot);
  const preview = useMemo(() => parseStorefrontPreview(hash), [hash]);

  const brand = useMemo(() => mergeBrand(store, preview), [store, preview]);
  const palette = useMemo(() => resolveStorefrontPalette(brand), [brand]);
  const fonts = useMemo(() => resolveStorefrontFonts(brand), [brand]);

  useEffect(() => {
    ensureBrandFonts(fonts);
  }, [fonts]);

  useEffect(() => {
    document.title = store.business.name;
  }, [store.business.name]);

  const theme = store.theme as { template?: unknown; motion?: unknown } | undefined;
  const template = preview.template ?? resolveTemplate(theme?.template);
  const motion = preview.motion ?? resolveMotion(theme?.motion);
  // Prévia do dono: mostra o layout do modo escolhido mesmo antes da carteira/abertura,
  // mas o envio do pedido é bloqueado no formulário. A prévia por hash pode esconder o
  // checkout para comparar a vitrine, nunca ligar venda numa loja informativa.
  const checkoutEnabled = store.preview
    ? store.mode !== "vitrine" && preview.checkoutEnabled !== false
    : store.checkoutEnabled !== false && preview.checkoutEnabled !== false;

  const themeVars = useMemo(() => ({ ...paletteCssVars(palette), ...fontsCssVars(fonts) }), [palette, fonts]);

  const Template = template === "editorial" ? TemplateEditorial : template === "vitrine" ? TemplateVitrine : TemplateBalcao;

  return (
    <div style={themeVars as CSSProperties}>
      {store.preview && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-950" role="status">
          Prévia da vitrine. Pagamento desligado; o link público continua fechado.
        </div>
      )}
      <Template store={store} controller={controller} motion={motion} checkoutEnabled={checkoutEnabled} />
    </div>
  );
}
