import type { Metadata } from "next";
import { Fraunces, Inter } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { siteUrl } from "@/lib/site-url";
import { ConvexClientProvider } from "./convex-client-provider";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", axes: ["opsz"] });

const title = "Boca a Boca — agentes que escutam e movimentam o seu negócio";
const description =
  "Agentes de IA que juntam o feedback espalhado na internet, mostram os gaps do negócio, acompanham tendências e produzem conteúdo com a mídia real da marca.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title,
  description,
  icons: { icon: "/favicon.svg" },
  // Compartilhamento: texto honesto, sem imagem inventada — ainda não existe asset de OG (1200×630)
  // no projeto e usar foto de comida da demo como capa da marca seria enganoso. Omisso de propósito.
  openGraph: {
    type: "website",
    locale: "pt_BR",
    url: "/",
    siteName: "Boca a Boca",
    title,
    description,
  },
  twitter: {
    card: "summary",
    title,
    description,
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${fraunces.variable}`}>
      <body className="antialiased">
        <ConvexClientProvider>{children}</ConvexClientProvider>
        <Toaster position="bottom-right" theme="light" />
      </body>
    </html>
  );
}
