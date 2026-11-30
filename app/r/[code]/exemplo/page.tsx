// Destino do link rastreado no restaurante de EXEMPLO (tenant demo, número de mentira). O /r/<code> já decidiu
// se o clique conta (sem robô, prefetch nem repetido); aqui o texto é neutro porque a página não sabe o resultado. Só responde para link ativo da demo: código de negócio real aqui cai em "/".
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CODE_RE } from "@/convex/lib/clicks";
import { callConvex } from "@/lib/links-server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Restaurante de exemplo · Boca a Boca", robots: { index: false, follow: false } };

type Preview = { businessName: string; message: string } | null;

export default async function ExemploPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!CODE_RE.test(code)) redirect("/");
  let data: Preview = null;
  try {
    data = await callConvex<Preview>(`/clicks/preview?code=${encodeURIComponent(code)}`, { method: "GET" });
  } catch {
    data = null;
  }
  if (!data) redirect("/");

  return (
    <main className="bg-background text-foreground flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="bg-card w-full max-w-md rounded-3xl border p-6 shadow-sm">
        <p className="text-ember text-xs font-semibold tracking-widest uppercase">Boca a Boca · exemplo</p>
        <h1 className="font-display mt-2 text-2xl leading-tight">{data.businessName} é um restaurante de exemplo</h1>
        <p className="text-muted-foreground mt-3 text-[15px] leading-relaxed">
          Num negócio real, aqui abriria o WhatsApp da casa com esta mensagem pronta:
        </p>
        <blockquote className="mt-3 rounded-2xl border-l-4 border-emerald-600 bg-emerald-50 p-4 text-[15px] leading-relaxed text-emerald-950">
          {data.message}
        </blockquote>
        <p className="mt-5 rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
          O painel do restaurante conta os cliques de pessoas; robôs, prévias de link e cliques repetidos em 30 min ficam de fora.
        </p>
        <p className="text-muted-foreground mt-4 text-xs leading-relaxed">
          Não guardamos seu IP nem usamos cookie: contamos o clique com um código anônimo que muda todo dia.
        </p>
        <Link href="/" className="text-ember mt-5 inline-block text-sm font-medium hover:underline">
          Conhecer o Boca a Boca →
        </Link>
      </div>
    </main>
  );
}
