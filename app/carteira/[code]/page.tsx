import type { Metadata } from "next";
import { notFound } from "next/navigation";
import WalletConnectClient from "./wallet-connect-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Conectar carteira",
  robots: { index: false, follow: false },
};

const CODE_RE = /^[A-Za-z0-9_-]{32}$/;

export default async function WalletConnectPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!CODE_RE.test(code)) notFound();
  return <WalletConnectClient code={code} />;
}
