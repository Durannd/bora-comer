// Página pública do negócio (/n/<slug>) para clientes, Google e IAs. TS puro (sem Convex): a query pública
// monta os dados com estas funções, e a página/llms.txt/JSON-LD leem o mesmo formato.
//
// Regra de ouro: só sai daqui o que já é público por natureza (nome, nicho, bairro, cardápio em destaque,
// ofertas, horário, FAQ publicada pelo dono) — nunca telefone cru, "não fazer", fatos internos nem autor
// de avaliação. Nada inventado: pergunta gerada só existe quando o dado que a responde existe.

import { publicOffers, type KnowledgeAudience } from "./serviceRule";
import { noDashes } from "./writingStyle";
import { isFoodNiche, normalizeNiche } from "./niche";
import { scrubPersonalData } from "./text";
import { stillValid } from "./validity";

/** "Bora Comer!" → "bora-comer"; "Salão da Cléo" → "salao-da-cleo". Vazio vira "negocio". */
export function slugify(name: string): string {
  const s = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return s || "negocio";
}

/** Slug válido em URL pública (mesmo formato do slugify). */
export const PUBLIC_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

export type PublicReview = { rating: number; text: string; source: string; date: number };
export type PublicFaq = { question: string; answer: string };
export type PublicPage = {
  slug: string;
  name: string;
  niche: string;
  neighborhood: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  isDemo: boolean;
  food: boolean;
  about: string | null;
  hours: string[];
  highlights: string[];
  offers: string[];
  faq: PublicFaq[];
  reviews: PublicReview[];
  /** Média e total das avaliações próprias com nota. Null na demo (dados fictícios) ou sem avaliação. */
  rating: { value: number; count: number } | null;
  whatsappPath: string | null;
  instagramUrl: string | null;
  ifoodUrl: string | null;
  updatedAt: number;
};

type KnowledgeRow = { kind: "oferta" | "fato" | "nao_fazer" | "historia"; text: string; audience?: KnowledgeAudience };
type SignalRow = {
  competitorId?: unknown;
  kind: string;
  source: string;
  rating?: number;
  text: string;
  date: number;
  sentiment?: string;
};

/** Fato que é horário de funcionamento (o único tipo de "fato" que vai para a página pública). */
const HOURS_RE = /\b(hor[aá]rio|abre|abrimos|aberto|funciona|funcionamos|fecha|fechamos)\b/i;

/** Só os blocos públicos da base de conhecimento: ofertas, horário e a história. */
export function publicKnowledge(rows: KnowledgeRow[]): { offers: string[]; hours: string[]; about: string | null } {
  // W10: sem meia-risca ("11h30–15h" vira "11h30 a 15h"). W11: regra de atendimento (cortesia para quem
  // teve problema) não é oferta pública.
  const clean = (t: string) => noDashes(scrubPersonalData(t.trim())).slice(0, 280);
  const about = rows.find((r) => r.kind === "historia")?.text;
  // Oferta com validade vencida e horário especial que já passou saem da página sozinhos.
  rows = rows.filter((r) => stillValid(r.text));
  return {
    offers: publicOffers(rows).map((r) => clean(r.text)).slice(0, 6),
    hours: rows.filter((r) => r.kind === "fato" && HOURS_RE.test(r.text)).map((r) => clean(r.text)).slice(0, 3),
    // A história também vai para a meta description: limpa como o resto.
    about: about ? noDashes(scrubPersonalData(about.trim())).slice(0, 400) : null,
  };
}

/**
 * Avaliações para mostrar: só as do próprio negócio (nunca de concorrente), com nota ≥ 4 e sem sentimento
 * negativo, texto limpo de dados pessoais e sem autor. Google fica de fora (não reproduzimos avaliações do Maps).
 */
export function publicReviews(signals: SignalRow[], limit = 6): PublicReview[] {
  return signals
    .filter(
      (s) =>
        !s.competitorId &&
        s.kind === "review" &&
        s.source !== "google" &&
        (s.rating ?? 0) >= 4 &&
        s.sentiment !== "negativo" &&
        s.text.trim().length >= 25,
    )
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.date - a.date)
    .slice(0, limit)
    .map((s) => ({ rating: s.rating!, text: scrubPersonalData(s.text.trim()).slice(0, 360), source: s.source, date: s.date }));
}

/** Nota agregada real (todas as avaliações próprias com nota, de 1 a 5). */
export function aggregateRating(signals: SignalRow[]): { value: number; count: number } | null {
  const rated = signals.filter((s) => !s.competitorId && s.kind === "review" && typeof s.rating === "number" && s.rating >= 1 && s.rating <= 5);
  if (!rated.length) return null;
  const avg = rated.reduce((sum, s) => sum + s.rating!, 0) / rated.length;
  return { value: Math.round(avg * 10) / 10, count: rated.length };
}

const norm = (q: string) => normalizeNiche(q).replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();

/**
 * FAQ da página: as perguntas que o dono publicou primeiro; depois as geradas dos próprios dados (só quando o
 * dado existe — sem dado, sem pergunta). Sem repetir pergunta.
 */
export function buildFaq(input: {
  published: PublicFaq[];
  name: string;
  niche: string;
  neighborhood: string;
  city: string;
  highlights: string[];
  offers: string[];
  hours: string[];
  hasWhatsapp: boolean;
  instagram: string | null;
  hasIfood: boolean;
}): PublicFaq[] {
  const { name } = input;
  const food = isFoodNiche(input.niche);
  const place = [input.neighborhood, input.city].filter(Boolean).join(", ");
  const generated: PublicFaq[] = [];
  if (place) generated.push({ question: `Onde fica o ${name}?`, answer: `${name} fica em ${place}.` });
  if (input.hours.length) generated.push({ question: `Qual o horário do ${name}?`, answer: input.hours.join(" ") });
  if (input.highlights.length)
    generated.push({
      question: food ? `O que pedir no ${name}?` : `O que o ${name} oferece?`,
      answer: `Os destaques da casa: ${input.highlights.join(", ")}.`,
    });
  if (input.offers.length) generated.push({ question: `O ${name} tem promoção?`, answer: input.offers.join(" ") });
  if (input.hasWhatsapp)
    generated.push({
      question: food ? `Dá para pedir pelo WhatsApp?` : `Como falar com o ${name}?`,
      answer: food ? `Sim: pelo WhatsApp, no botão desta página. A mensagem já vai pronta.` : `Pelo WhatsApp, no botão desta página. A mensagem já vai pronta.`,
    });
  if (input.hasIfood && food) generated.push({ question: `O ${name} está no iFood?`, answer: `Sim, o ${name} também atende pelo iFood.` });
  if (input.instagram) generated.push({ question: `Qual o Instagram do ${name}?`, answer: `É ${input.instagram}.` });

  const seen = new Set<string>();
  const out: PublicFaq[] = [];
  for (const item of [...input.published, ...generated]) {
    const key = norm(item.question);
    if (!key || !item.answer.trim() || seen.has(key)) continue;
    seen.add(key);
    out.push({ question: item.question.trim(), answer: item.answer.trim() });
  }
  return out.slice(0, 12);
}

/** "@boracomer.cwb" ou URL → URL do perfil; qualquer outra coisa → null. */
export function instagramUrl(handle: string | undefined | null): string | null {
  const h = (handle ?? "").trim();
  if (!h) return null;
  const fromUrl = /instagram\.com\/([\w.]{1,30})/i.exec(h)?.[1];
  const user = fromUrl ?? (/^@?([\w.]{1,30})$/.exec(h)?.[1] || null);
  return user ? `https://www.instagram.com/${user}/` : null;
}

/** Só URL https de verdade (o campo é livre no cadastro). */
export function safeHttpsUrl(url: string | undefined | null): string | null {
  try {
    const u = new URL((url ?? "").trim());
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** W07: link do iFood só quando é a página de uma loja (https, domínio do iFood, caminho além da home). */
export function ifoodStoreUrl(url: string | undefined | null): string | null {
  const safe = safeHttpsUrl(url);
  if (!safe) return null;
  const u = new URL(safe);
  if (!/(^|\.)ifood\.com\.br$/i.test(u.hostname)) return safe;
  return u.pathname.replace(/\/+$/, "").split("/").filter(Boolean).length >= 2 ? safe : null;
}

/**
 * W06: o @ do Instagram que aparece em público. Com o Instagram conectado, vale a conta real (a que publica);
 * senão, o @ do cadastro. "@boracomer.cwb" (cadastro) × "@boracomer.demo" (conta conectada) → o conectado.
 */
export function publicInstagramHandle(connectedUsername: string | undefined | null, registered: string | undefined | null): string | null {
  const real = (connectedUsername ?? "").trim().replace(/^@/, "");
  if (/^[\w.]{1,30}$/.test(real)) return `@${real}`;
  const reg = (registered ?? "").trim();
  if (!reg) return null;
  const fromUrl = /instagram\.com\/([\w.]{1,30})/i.exec(reg)?.[1];
  const user = fromUrl ?? /^@?([\w.]{1,30})$/.exec(reg)?.[1];
  return user ? `@${user}` : null;
}

/** Tipo schema.org pelo nicho (o mais específico que tivermos certeza; senão LocalBusiness). */
export function schemaType(niche: string): string {
  const n = normalizeNiche(niche);
  const rules: Array<[RegExp, string]> = [
    [/padaria|panifica|confeitaria/, "Bakery"],
    [/\bcafe\b|cafeteria/, "CafeOrCoffeeShop"],
    [/\bbar\b|bares|boteco|pub\b|choperia|cervejaria/, "BarOrPub"],
    [/sorvet|gelateria|acai/, "IceCreamShop"],
    [/salao|cabeleire|barbearia|estetica|manicure|beleza/, "BeautySalon"],
    [/academia|crossfit|pilates|studio de treino/, "HealthClub"],
    [/pet ?shop|veterinar/, "PetStore"],
    [/floricultura/, "Florist"],
    [/livraria/, "BookStore"],
    [/loja|boutique|moda|roupa|calcad/, "Store"],
  ];
  for (const [re, type] of rules) if (re.test(n)) return type;
  return isFoodNiche(niche) ? "Restaurant" : "LocalBusiness";
}

/** JSON-LD da página: o negócio (com cardápio e nota só se houver dado real) + FAQPage. */
export function jsonLd(page: PublicPage, url: string): Record<string, unknown>[] {
  const business: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": schemaType(page.niche),
    "@id": `${url}#negocio`,
    name: page.name,
    url,
    description: page.about ?? `${page.name}: ${page.niche} em ${[page.neighborhood, page.city].filter(Boolean).join(", ")}.`,
    address: {
      "@type": "PostalAddress",
      addressLocality: page.city.split(",")[0]?.trim() || page.city,
      ...(page.city.includes(",") ? { addressRegion: page.city.split(",").pop()!.trim() } : {}),
      addressCountry: "BR",
    },
  };
  if (page.latitude !== null && page.longitude !== null)
    business.geo = { "@type": "GeoCoordinates", latitude: page.latitude, longitude: page.longitude };
  const sameAs = [page.instagramUrl, page.ifoodUrl].filter(Boolean);
  if (sameAs.length) business.sameAs = sameAs;
  if (page.food) business.servesCuisine = page.niche;
  if (page.food && page.highlights.length)
    business.hasMenu = {
      "@type": "Menu",
      name: `Destaques do ${page.name}`,
      hasMenuSection: {
        "@type": "MenuSection",
        name: "Destaques da casa",
        hasMenuItem: page.highlights.map((name) => ({ "@type": "MenuItem", name })),
      },
    };
  if (page.offers.length)
    business.makesOffer = page.offers.map((description) => ({ "@type": "Offer", description }));
  if (page.rating && !page.isDemo)
    business.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: page.rating.value,
      reviewCount: page.rating.count,
      bestRating: 5,
      worstRating: 1,
    };
  const out: Record<string, unknown>[] = [business];
  if (page.faq.length)
    out.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: page.faq.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
    });
  return out;
}

/** /n/<slug>/llms.txt: o mesmo conteúdo da página em texto simples para assistentes de IA. */
export function llmsTxt(page: PublicPage, url: string): string {
  const place = [page.neighborhood, page.city].filter(Boolean).join(", ");
  const lines = [`# ${page.name}`, "", `> ${page.niche} em ${place}.${page.about ? ` ${page.about}` : ""}`, ""];
  const block = (title: string, items: string[]) => {
    if (!items.length) return;
    lines.push(`## ${title}`, "", ...items.map((i) => `- ${i}`), "");
  };
  block("Horário", page.hours);
  block(page.food ? "Destaques do cardápio" : "Destaques", page.highlights);
  block("Ofertas", page.offers);
  if (page.faq.length) {
    lines.push("## Perguntas frequentes", "");
    for (const f of page.faq) lines.push(`### ${f.question}`, "", f.answer, "");
  }
  if (page.rating && !page.isDemo) lines.push("## Avaliações", "", `Nota média ${page.rating.value.toFixed(1)} de 5 em ${page.rating.count} avaliações.`, "");
  const links = [
    `- [Página do ${page.name}](${url})`,
    page.whatsappPath ? `- [WhatsApp](${new URL(page.whatsappPath, url).toString()})` : null,
    page.instagramUrl ? `- [Instagram](${page.instagramUrl})` : null,
    page.ifoodUrl ? `- [iFood](${page.ifoodUrl})` : null,
  ].filter(Boolean) as string[];
  lines.push("## Links", "", ...links, "");
  if (page.isDemo) lines.push("_Negócio de exemplo (demonstração do Ravi): dados fictícios._", "");
  return lines.join("\n");
}

export type PageTheme = { primary: string; accent: string; soft: string; ink: string };

/** Paleta pela cara do nicho (comida quente, beleza rosada, saúde verde…), estável por negócio. */
export function pageTheme(niche: string): PageTheme {
  const n = normalizeNiche(niche);
  if (/salao|beleza|estetica|manicure|cabeleire/.test(n)) return { primary: "#9d174d", accent: "#f9a8d4", soft: "#fdf2f8", ink: "#3b0a20" };
  if (/barbearia/.test(n)) return { primary: "#1f2937", accent: "#d4a373", soft: "#f5f1ea", ink: "#111827" };
  if (/academia|pilates|crossfit|saude|clinica/.test(n)) return { primary: "#166534", accent: "#86efac", soft: "#f0fdf4", ink: "#052e16" };
  if (/pet|veterinar/.test(n)) return { primary: "#0e7490", accent: "#fcd34d", soft: "#ecfeff", ink: "#083344" };
  if (/\bcafe\b|cafeteria|padaria|confeitaria|doce/.test(n)) return { primary: "#7c4a21", accent: "#f2c14e", soft: "#fbf5ec", ink: "#2b1d14" };
  if (isFoodNiche(niche)) return { primary: "#c2410c", accent: "#f2c14e", soft: "#fff7ed", ink: "#2b1d14" };
  return { primary: "#1d4ed8", accent: "#fbbf24", soft: "#eff6ff", ink: "#0f172a" };
}

// ---------- Arquivos da raiz do site (W03/W04/W05) ----------

/** /llms.txt da raiz: o que é o Ravi e cada página pública no ar (a demo marcada como demonstração). */
export function rootLlmsTxt(origin: string, pages: Array<{ slug: string; name: string; demo: boolean }>): string {
  const page = (p: { slug: string; name: string; demo: boolean }) =>
    `- [${p.name}](${origin}/n/${p.slug}): página pública${p.demo ? " (demonstração, dados de exemplo)" : ""} ([texto](${origin}/n/${p.slug}/llms.txt))`;
  return [
    "# Ravi",
    "",
    "> Social media + influencer numa plataforma só, para pequenos comércios locais: escuta o que falam do negócio, produz conteúdo com a mídia real da casa e publica a página que o Google e as IAs leem.",
    "",
    // Sempre há ao menos um link: sem nenhum, o Lighthouse (agentic browsing) reprova o arquivo.
    `- [Entrar ou testar a demonstração](${origin}/entrar)`,
    "",
    "## Páginas dos negócios",
    "",
    ...(pages.length ? pages.map(page) : ["- Nenhuma página pública ainda."]),
    "",
  ].join("\n");
}

/** Rotas do app que pedem login (não são para buscadores). */
export const PRIVATE_PATHS = [
  "/api/",
  "/agentes",
  "/conectar",
  "/configuracoes",
  "/copiloto",
  "/equipe",
  "/escuta",
  "/estudio",
  "/inteligencia",
  "/mercado",
  "/novo-negocio",
  "/ordens",
  "/parcerias",
  "/plano",
  "/previa",
  "/r/",
  "/tendencias",
  "/visibilidade",
];
