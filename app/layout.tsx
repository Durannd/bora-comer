import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Bora Comer | Central de IA",
  description: "Escritório virtual de produção para Bruna e Akemi, com gerenciamento de investigações e agentes de inteligência artificial.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className="antialiased">{children}</body>
    </html>
  );
}
