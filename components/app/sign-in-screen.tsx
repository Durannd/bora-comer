"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { KeyRound, Loader2, Mail } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DEMO_LOGIN } from "@/lib/demo-login";
import { errorMessage } from "@/lib/errors";
import { safeRedirectPath } from "@/lib/redirect";

/** Para onde o link mágico volta: a página em que a pessoa estava (ex.: /plano), nunca outro site. */
function currentPath(): string {
  if (typeof window === "undefined") return "/";
  return safeRedirectPath(`${window.location.pathname}${window.location.search}`);
}

/** Tela de entrada: conta de demonstração (e-mail e senha públicos) ou link mágico (conta real). */
export function SignInScreen() {
  const { signIn } = useAuthActions();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState<"email" | "demo" | null>(null);
  const [demoEmail, setDemoEmail] = useState("");
  const [demoPassword, setDemoPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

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

  const enterDemo = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("demo");
    setError(null);
    try {
      // A membership de equipe na demo é criada logo depois, quando a sessão chega (AppShell).
      await signIn("password", { flow: "signIn", email: demoEmail.trim().toLowerCase(), password: demoPassword });
    } catch {
      setError("E-mail ou senha da demonstração incorretos. Confira os dados acima.");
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
        <p className="text-muted-foreground mb-6 text-sm">
          Agentes de IA que escutam o que falam do seu negócio, mostram o que ajustar e preparam conteúdo com a sua mídia real. Para
          qualquer comércio local: restaurante, loja, salão, pet shop, oficina.
        </p>

        <section className="bg-card mb-4 rounded-2xl border p-5">
          <h2 className="mb-1 font-medium">Conta de demonstração</h2>
          <p className="text-muted-foreground mb-3 text-sm">
            Abre o exemplo <b>Bora Comer</b>, uma hamburgueria fictícia de Curitiba, compartilhado por todos que testam. Os posts aprovados
            podem ser publicados de verdade no Instagram <b>@boracomer.demo</b>. O uso diário é limitado.
          </p>
          <p className="bg-muted mb-4 rounded-lg px-3 py-2 font-mono text-xs">
            e-mail: {DEMO_LOGIN.email}
            <br />
            senha: {DEMO_LOGIN.password}
          </p>
          <form onSubmit={enterDemo} className="flex flex-col gap-3">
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
              size="lg"
              className="bg-ember hover:bg-ember/90 w-full text-white max-md:h-11"
              disabled={busy !== null || !demoEmail.trim() || !demoPassword}
              aria-busy={busy === "demo"}
            >
              {busy === "demo" ? <Loader2 className="animate-spin" /> : <KeyRound />} Entrar na demonstração
            </Button>
          </form>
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
                disabled={busy !== null || !email.trim()}
                aria-busy={busy === "email"}
              >
                {busy === "email" ? <Loader2 className="animate-spin" /> : <Mail />} Enviar link de acesso
              </Button>
            </form>
          )}
        </section>

        {error && (
          <p role="alert" className="text-destructive mt-4 text-sm">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
