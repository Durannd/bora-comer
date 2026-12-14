"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { Check, Loader2, Mail, PlayCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { captureAcquisition } from "@/lib/acquisition";
import { errorMessage } from "@/lib/errors";
import { safeRedirectPath } from "@/lib/redirect";

/** Para onde o link mágico volta: a página em que a pessoa estava (ex.: /plano), nunca outro site. */
function currentPath(): string {
  if (typeof window === "undefined") return "/";
  return safeRedirectPath(`${window.location.pathname}${window.location.search}`);
}

/** Tela de entrada: link mágico por e-mail (conta real) ou "Entrar na demo" (sessão anônima). */
export function SignInScreen() {
  const { signIn } = useAuthActions();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState<"email" | "demo" | null>(null);
  const [error, setError] = useState<string | null>(null);

  // First-touch de campanha: guarda utm/referrer da chegada (sem PII) para o funil de aquisição.
  // Não muda auth nem redirect — só anota para o createBusiness/joinDemo mandarem depois.
  useEffect(() => {
    captureAcquisition();
  }, []);

  const sendLink = async (event: FormEvent) => {
    event.preventDefault();
    const clean = email.trim().toLowerCase();
    if (!clean) return;
    setBusy("email");
    setError(null);
    try {
      await signIn("resend", { email: clean, redirectTo: currentPath() });
      setSentTo(clean);
    } catch (e) {
      setError(errorMessage(e, "Não deu para enviar o link agora. Confira o e-mail e tente de novo."));
    } finally {
      setBusy(null);
    }
  };

  const enterDemo = async () => {
    setBusy("demo");
    setError(null);
    try {
      // A membership de convidado é criada logo depois, quando a sessão anônima chega (AppShell).
      await signIn("anonymous");
    } catch (e) {
      setError(errorMessage(e, "Não deu para abrir a demo agora. Tente de novo em instantes."));
      setBusy(null);
    }
  };

  return (
    <main className="bg-background flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center gap-2">
          <span className="bg-mustard text-sidebar-primary-foreground grid size-9 place-items-center rounded-full text-lg font-bold">
            “
          </span>
          <span className="font-display text-2xl tracking-tight">Boca a Boca</span>
        </div>
        <h1 className="font-display mb-2 text-3xl tracking-tight">Entrar</h1>
        <p className="text-muted-foreground mb-4 text-sm">
          Para restaurantes, lojas e serviços locais: agentes de IA que escutam o que falam do seu negócio, mostram o que ajustar e preparam conteúdo com a sua mídia real.
        </p>
        <ul className="mb-6 space-y-1.5 text-sm">
          {[
            "Respostas prontas para as avaliações que chegam — você só aprova",
            "Plano da semana e posts montados com as fotos reais do seu negócio",
            "Alerta quando surge avaliação negativa ou tendência que combina com a casa",
          ].map((item) => (
            <li key={item} className="flex items-start gap-2">
              <Check className="text-basil mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{item}</span>
            </li>
          ))}
          <li className="text-muted-foreground pt-1 text-xs">
            Nada é publicado sem a sua aprovação. Na demo, os dados são de exemplo e vêm rotulados.
          </li>
        </ul>

        <section className="bg-card mb-4 rounded-2xl border p-5">
          <h2 className="mb-1 font-medium">Ver a demo agora</h2>
          <p className="text-muted-foreground mb-4 text-sm">
            Sem cadastro: abre o restaurante fictício <b>Bora Comer</b> (Curitiba). Dá para rodar os agentes, aprovar respostas e criar
            posts — o uso diário da demo é limitado.
          </p>
          <Button
            size="lg"
            className="bg-ember hover:bg-ember/90 w-full text-white"
            disabled={busy !== null}
            aria-busy={busy === "demo"}
            onClick={enterDemo}
          >
            {busy === "demo" ? <Loader2 className="animate-spin" /> : <PlayCircle />} Entrar na demo
          </Button>
        </section>

        <section className="bg-card rounded-2xl border p-5">
          <h2 className="mb-1 font-medium">Usar com o meu negócio</h2>
          {sentTo ? (
            <div role="status" className="text-sm">
              <p className="mb-2">
                Enviamos um link para <b>{sentTo}</b>. Abra o e-mail neste aparelho e clique em <b>Entrar agora</b>.
              </p>
              <p className="text-muted-foreground mb-3">O link vale por 20 minutos. Não chegou? Confira o spam.</p>
              <Button variant="outline" size="sm" onClick={() => setSentTo(null)}>
                Usar outro e-mail
              </Button>
            </div>
          ) : (
            <form onSubmit={sendLink} className="flex flex-col gap-3">
              <p className="text-muted-foreground text-sm">Sem senha: mandamos um link de acesso para o seu e-mail.</p>
              <label className="text-sm">
                <span className="text-muted-foreground mb-1 block text-xs">E-mail</span>
                <Input
                  type="email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  required
                  placeholder="voce@seunegocio.com.br"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <Button type="submit" variant="outline" disabled={busy !== null || !email.trim()} aria-busy={busy === "email"}>
                {busy === "email" ? <Loader2 className="animate-spin" /> : <Mail />} Enviar link de acesso
              </Button>
            </form>
          )}
        </section>

        <p className="text-muted-foreground mt-4 text-center text-xs">
          Quer entender antes? <Link href="/para-negocios-locais" className="underline underline-offset-2">Veja como funciona para negócios locais</Link>.
        </p>

        {error && (
          <p role="alert" className="text-destructive mt-4 text-sm">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
