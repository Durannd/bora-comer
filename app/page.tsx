import type { Metadata } from "next";
import { HomeGate } from "@/components/app/home-gate";
import { Landing } from "@/components/app/landing";
import { ORDEM_PLANOS, PLANOS } from "@/convex/lib/planos";
import { CONTENT_UPDATED_AT, FAQ, LINKS, ONE_LINER, SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    siteName: "Ravi",
    url: "/",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION },
  other: { date: CONTENT_UPDATED_AT, "last-modified": CONTENT_UPDATED_AT },
};

/** Um bloco <script> por assunto, com o produto primeiro: leitor que corta a página ainda vê o que é e quanto custa. */
const JSON_LD = [
  {
    "@type": "SoftwareApplication",
    "@id": `${SITE_URL}/#produto`,
    name: "Ravi",
    url: SITE_URL,
    description: ONE_LINER,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, Telegram, WhatsApp",
    inLanguage: "pt-BR",
    audience: { "@type": "BusinessAudience", audienceType: "Pequenos negócios locais" },
    publisher: { "@id": `${SITE_URL}/#organizacao` },
    offers: ORDEM_PLANOS.map((p) => ({
      "@type": "Offer",
      name: PLANOS[p].nome,
      price: PLANOS[p].precoMes,
      priceCurrency: "BRL",
      description: "por mês",
    })),
  },
  {
    "@type": "Organization",
    "@id": `${SITE_URL}/#organizacao`,
    name: "Ravi",
    url: SITE_URL,
    logo: `${SITE_URL}/favicon.svg`,
    sameAs: [LINKS.repo],
  },
  {
    "@type": "WebSite",
    "@id": `${SITE_URL}/#site`,
    name: "Ravi",
    url: SITE_URL,
    inLanguage: "pt-BR",
    publisher: { "@id": `${SITE_URL}/#organizacao` },
  },
  {
    "@type": "FAQPage",
    mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  },
].map((block) => ({ type: block["@type"], json: JSON.stringify({ "@context": "https://schema.org", ...block }).replace(/</g, "\\u003c") }));

/**
 * Antes do primeiro quadro: quem já tem sessão (ou chega pelo link mágico `?code=`) não vê a página pública
 * piscar. Só lê o nome da chave do Convex Auth, nunca o valor. O HomeGate tira a marca quando a sessão resolve.
 */
const convexNamespace = (process.env.NEXT_PUBLIC_CONVEX_URL ?? "").replace(/[^a-zA-Z0-9]/g, "");
const sessionKeyTest = convexNamespace
  ? `x===${JSON.stringify(`__convexAuthJWT_${convexNamespace}`)}`
  : 'x.indexOf("__convexAuthJWT")===0';
const SESSION_HINT = `try{var d=document.documentElement,k=Object.keys(localStorage);if(/[?&]code=/.test(location.search)||k.some(function(x){return ${sessionKeyTest}&&localStorage.getItem(x)}))d.dataset.sessao="abrindo"}catch(e){}`;

/**
 * "/" é a página pública, pronta no HTML do servidor (buscadores, IAs e o primeiro quadro não dependem de
 * JavaScript). Para quem já entrou, o HomeGate troca pela Hoje.
 */
export default function HomePage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: SESSION_HINT }} />
      {JSON_LD.map((b) => (
        <script key={b.type} type="application/ld+json" dangerouslySetInnerHTML={{ __html: b.json }} />
      ))}
      <HomeGate>
        <Landing />
      </HomeGate>
    </>
  );
}
