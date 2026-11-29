import type { Metadata } from "next";
import { Fraunces, Inter } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { ConvexClientProvider } from "./convex-client-provider";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", axes: ["opsz"] });

export const metadata: Metadata = {
  title: "Boca a Boca: agentes que escutam e movimentam o seu negócio",
  description:
    "Agentes de IA para pequenos comércios locais (restaurantes, lojas, salões, serviços): juntam o feedback espalhado na internet, mostram o que melhorar no negócio, acompanham tendências e produzem conteúdo com a mídia real da marca.",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${fraunces.variable}`}>
      <body className="antialiased">
        <ConvexClientProvider>{children}</ConvexClientProvider>
        {/* No desktop o toast fica acima do botão "Perguntar ao Boca" (right-6 bottom-6, 48 px), sem cobri-lo. */}
        <Toaster position="bottom-right" theme="light" offset={{ bottom: 88, right: 24 }} />
      </body>
    </html>
  );
}
