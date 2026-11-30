"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { KeyRound, Loader2, Mail, Play } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDemoSignIn } from "@/hooks/use-demo-sign-in";
import { DEMO_LOGIN } from "@/lib/demo-login";
import { errorMessage } from "@/lib/errors";
import { safeRedirectPath } from "@/lib/redirect";

/** Para onde o link mágico volta: a página em que a pessoa estava (ex.: /plano), nunca outro site. */
function currentPath(): string {
  if (typeof window === "undefined") return "/";
  return safeRedirectPath(`${window.location.pathname}${window.location.search}`);
}

/** Tela de entrada: demo de um clique (conta pública) ou link mágico (conta real). */
export function SignInScreen() {
  const { signIn } = useAuthActions();
  const demo = useDemoSignIn();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [demoEmail, setDemoEmail] = useState("");
  const [demoPassword, setDemoPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const busy = sending || demo.busy;

  const sendLink = async (event: FormEvent) => {
    event.preventDefault();
    const clean = email.trim().toLowerCase();
    if (!clean) return;
    setSending(true);
    setError(null);
    try {
      await signIn("resend", { email: clean, redirectTo: currentPath() });
      setSentTo(clean);
    } catch (e) {
      setError(errorMessage(e, "Não deu para enviar o link agora. Confira o e-mail e tente de novo."));
    } finally {
      setSending(false);
    }
  };

  const enterDemoTyped = (event: FormEvent) => {
    event.preventDefault();
    void demo.enter({ email: demoEmail, password: demoPassword });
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
        <p className="text-muted-foreground mb-6 text-sm">
          Social media e influencer do seu negócio numa plataforma só: escuta o que falam de você, mostra o que ajustar e prepara os
          posts com as suas fotos. Para qualquer comércio local: restaurante, loja, salão, pet shop, oficina.
        </p>

        <section className="bg-card mb-4 rounded-2xl border p-5">
          <h2 className="mb-1 font-medium">Ver a demonstração</h2>
          <p className="text-muted-foreground mb-4 text-sm">
            Abre o exemplo <b>Bora Comer</b>, uma hamburgueria fictícia de Curitiba, compartilhado por todos que testam. Os posts aprovados
            podem ser publicados de verdade no Instagram <b>@boracomer.demo</b>. O uso diário é limitado.
          </p>
          <Button
            type="button"
            size="lg"
            className="bg-ember hover:bg-ember/90 h-12 w-full text-base text-white"
            disabled={busy}
            aria-busy={demo.busy}
            onClick={() => void demo.enter()}
          >
            {demo.busy ? <Loader2 className="animate-spin" /> : <Play />} Entrar na demo
          </Button>
          <details className="mt-3 text-sm">
            <summary className="text-muted-foreground flex min-h-11 cursor-pointer items-center md:min-h-8">
              Prefere digitar o e-mail e a senha da demo?
            </summary>
            <p className="bg-muted my-3 rounded-lg px-3 py-2 font-mono text-xs">
              e-mail: {DEMO_LOGIN.email}
              <br />
              senha: {DEMO_LOGIN.password}
            </p>
            <form onSubmit={enterDemoTyped} className="flex flex-col gap-3">
              <label className="text-sm">
                <span className="text-muted-foreground mb-1 block text-xs">E-mail</span>
                <Input
                  type="email"
                  name="username"
                  autoComplete="username"
                  inputMode="email"
                  required
                  value={demoEmail}
                  onChange={(e) => setDemoEmail(e.target.value)}
                  className="max-md:h-11"
                />
              </label>
              <label className="text-sm">
                <span className="text-muted-foreground mb-1 block text-xs">Senha</span>
                <Input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                  value={demoPassword}
                  onChange={(e) => setDemoPassword(e.target.value)}
                  className="max-md:h-11"
                />
              </label>
              <Button
                type="submit"
                variant="outline"
                className="max-md:h-11"
                disabled={busy || !demoEmail.trim() || !demoPassword}
              >
                <KeyRound /> Entrar com e-mail e senha
              </Button>
            </form>
          </details>
        </section>

        <section className="bg-card rounded-2xl border p-5">
          <h2 className="mb-1 font-medium">Usar com o meu negócio</h2>
          {sentTo ? (
            <div role="status" className="text-sm">
              <p className="mb-2">
                Enviamos um link para <b>{sentTo}</b>. Abra o e-mail neste aparelho e clique em <b>Entrar agora</b>.
              </p>
              <p className="text-muted-foreground mb-3">O link vale por 20 minutos. Não chegou? Confira o spam.</p>
              <Button variant="outline" size="sm" className="max-md:h-11" onClick={() => setSentTo(null)}>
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
                  className="max-md:h-11"
                />
              </label>
              <Button
                type="submit"
                variant="outline"
                className="max-md:h-11"
                disabled={busy || !email.trim()}
                aria-busy={sending}
              >
                {sending ? <Loader2 className="animate-spin" /> : <Mail />} Enviar link de acesso
              </Button>
            </form>
          )}
        </section>

        {(error || demo.error) && (
          <p role="alert" className="text-destructive mt-4 text-sm">
            {error ?? demo.error}
          </p>
        )}
      </div>
    </main>
  );
}
