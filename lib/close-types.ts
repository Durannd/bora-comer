// Tipos públicos do Ravi Close compartilhados entre páginas server-side e componentes cliente.
// Não incluem ids internos do Convex nem dados privados do dono/comprador.
export type CatalogAvailability = "disponivel" | "acabou" | "pausado";
export type PaymentToken = "SOL" | "USDC";
export type PaymentCluster = "mainnet" | "devnet";
export type OrderStatus = "cotando" | "pendente" | "pago" | "expirado" | "cancelado" | "erro";

export type PublicCatalogItem = {
  id: string;
  name: string;
  kind: "produto" | "servico";
  description?: string;
  priceCents?: number;
  currency: "BRL";
  unit?: string;
  availability: CatalogAvailability;
  stockQuantity?: number;
  depositCents?: number;
  durationMinutes?: number;
};

export type PublicStore = {
  business: {
    name: string;
    niche: string;
    neighborhood: string;
    city: string;
    slug: string;
  };
  items: PublicCatalogItem[];
  payment: {
    token: PaymentToken;
    cluster: PaymentCluster;
  };
};

export type PublicOrder = {
  code: string;
  status: OrderStatus;
  title: string;
  description?: string;
  quantity: number;
  totalCents: number;
  chargeCents: number;
  chargeType: "total" | "sinal";
  businessName: string;
  storeSlug?: string;
  paymentToken: PaymentToken;
  paymentCluster: PaymentCluster;
  recipientWallet: string;
  amountToken?: string;
  paymentUrl?: string;
  quoteBrlPerToken?: number;
  quoteAt?: number;
  quoteExpiresAt?: number;
  quoteSource?: string;
  quoteEndpoint?: string;
  quoteStale?: boolean;
  quoteMarketAt?: number;
  quoteVolume24hUsd?: number;
  quoteReserveUsd?: number;
  quotePriceChange24hPct?: number;
  quoteMarketStatus?: "verificado" | "atencao" | "parcial";
  quoteMarketSummary?: string;
  signature?: string;
  paidAt?: number;
  paymentError?: string;
  expiresAt: number;
  createdAt: number;
  item?: PublicCatalogItem;
};

export type BuyerCheckoutSuggestion = {
  itemId: string;
  itemName: string;
  quantity: number;
  chargeType: "total" | "sinal";
  priceCents?: number;
  unit?: string;
  depositCents?: number;
};

export type BuyerMessage = {
  role: "user" | "assistant";
  content: string;
  status: "gerando" | "ok" | "erro";
  createdAt: number;
  checkout?: BuyerCheckoutSuggestion;
};

export type BuyerConversation = {
  sessionToken: string;
  messages: BuyerMessage[];
};

export type CheckoutCreateInput = {
  slug: string;
  itemId: string;
  quantity?: number;
  chargeType?: "total" | "sinal";
  buyerName?: string;
  buyerContact?: string;
  sessionToken?: string;
  linkCode?: string;
  sourceChannel?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
};

export type CheckoutCreateResult =
  | { ok: true; order: PublicOrder; sessionToken?: string }
  | { ok: false; error: string };

export type BuyerMessageResult =
  | { ok: true; conversation: BuyerConversation }
  | { ok: false; error: string };
