import type { Metadata } from "next";
import { Fraunces, Inter } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { ConvexClientProvider } from "./convex-client-provider";
import { LINKS, SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "@/lib/site";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", axes: ["opsz"] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: "%s | Ravi" },
  description: SITE_DESCRIPTION,
  applicationName: "Ravi",
  authors: [{ name: "Equipe Ravi", url: LINKS.repo }],
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning className={`${inter.variable} ${fraunces.variable}`}>
      <body className="antialiased">
        <ConvexClientProvider>{children}</ConvexClientProvider>
        {/* No desktop o toast fica acima do botão "Perguntar ao Ravi" (right-6 bottom-6, 48 px), sem cobri-lo. */}
        <Toaster position="bottom-right" theme="light" offset={{ bottom: 88, right: 24 }} />
      </body>
    </html>
  );
}
