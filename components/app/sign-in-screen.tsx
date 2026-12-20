"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { KeyRound, Loader2, Mail, Play } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { normalizeLoginCode } from "@/convex/lib/authCode";
import { Button } from "@/components/ui/button";
import { AvisoDeErro, useFalha, type Falha } from "@/components/app/aviso-de-erro";
import { Campo } from "@/components/app/campo";
import { BigButton, ErrorNote, QuietButton, StepShell } from "@/components/first-post/shell";
import { Input } from "@/components/ui/input";
import { useDemoSignIn } from "@/hooks/use-demo-sign-in";
import { useLinkLogin } from "@/hooks/use-link-login";
import { captureAcquisition } from "@/lib/acquisition";
import { DEMO_LOGIN } from "@/lib/demo-login";
import { mascaraCodigoDeEntrada, problemaEmail } from "@/lib/campos";
import { entenderErro, UserError } from "@/lib/errors";
import { safeRedirectPath } from "@/lib/redirect";

/** Para onde o link mágico volta: a página em que a pessoa estava (ex.: /plano), nunca outro site. */
function currentPath(): string {
  if (typeof window === "undefined") return "/";
  return safeRedirectPath(`${window.location.pathname}${window.location.search}`);
}

/**
 * Tela de entrada: demo de um clique (conta pública) ou link mágico (conta real).
 * `start`: veio de "Começar agora"; só e-mail e depois código, sem a demo.
 */
export function SignInScreen({ start = false }: { start?: boolean }) {
  const link = useLinkLogin().state;
  // First-touch de campanha: guarda utm/referrer da chegada (sem PII) para o funil de aquisição.
  // Não muda auth nem redirect — só anota para o createBusiness/joinDemo mandarem depois.
  useEffect(() => {
    captureAcquisition();
  }, []);
  if (link.status === "exchanging") {
    return (
      <div className="text-muted-foreground flex min-h-screen items-center justify-center gap-2 text-sm" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Entrando com o link do e-mail…
      </div>
    );
  }
  // Monta o formulário só depois da troca do link: o e-mail do link que falhou já chega preenchido.
  const Form = start ? StartForm : SignInForm;
  return <Form linkFailed={link.status === "failed" && !link.semInternet} linkOffline={link.status === "failed" && link.semInternet} linkEmail={link.status === "failed" ? link.email : null} />;
}

type FormProps = { linkFailed: boolean; linkOffline: boolean; linkEmail: string | null };

/** E-mail → código. O mesmo login nas duas telas de entrada. */
function useEmailSignIn(linkEmail: string | null) {
  const { signIn } = useAuthActions();
  const [email, setEmail] = useState(linkEmail ?? "");
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const { falha, falhou, limpar, deuCerto } = useFalha();

  const sendLink = async (event?: FormEvent) => {
    event?.preventDefault();
    const clean = email.trim().toLowerCase();
    if (!clean) return;
    setSending(true);
    limpar();
    try {
      await signIn("resend", { email: clean, redirectTo: currentPath() });
      deuCerto();
      setSentTo(clean);
      setCode("");
    } catch (e) {
      falhou(e, "Não consegui mandar o código agora. Confira se o e-mail está certo e tente de novo.");
    } finally {
      setSending(false);
    }
  };

  /** Código do e-mail digitado aqui mesmo: entra sem depender de abrir o link neste navegador. */
  const enterWithCode = async (event: FormEvent) => {
    event.preventDefault();
    const clean = normalizeLoginCode(code);
    if (!sentTo || !clean) return;
    setChecking(true);
    limpar();
    try {
      const res = await signIn("resend", { email: sentTo, code: clean });
      if (!res.signingIn) throw new UserError(CODIGO_ERRADO);
    } catch (e) {
      // Sem internet o código pode estar certo: não manda a pessoa pedir outro à toa.
      falhou(entenderErro(e).tipo === "internet" ? e : new UserError(CODIGO_ERRADO));
      setChecking(false);
    }
  };

  const changeEmail = () => {
    setSentTo(null);
    deuCerto();
  };

  return { email, setEmail, code, setCode, checking, sentTo, changeEmail, sending, falha, sendLink, enterWithCode };
}

const CODIGO_ERRADO = "Esse código não confere ou já venceu. Olhe o e-mail mais novo que mandamos, ou peça outro código.";

const LINK_SEM_INTERNET = "A internet caiu na hora de entrar. O link do e-mail ainda pode valer: confira a internet e abra ele de novo.";

function ErroDeEntrada({ falha }: { falha: Falha | null }) {
  return <AvisoDeErro falha={falha} assunto="entrar na minha conta" />;
}

function StartForm({ linkFailed, linkOffline, linkEmail }: FormProps) {
  const { email, setEmail, code, setCode, checking, sentTo, changeEmail, sending, falha, sendLink, enterWithCode } = useEmailSignIn(linkEmail);
  const busy = sending || checking;
  const input = "bg-card h-14 rounded-2xl px-4 text-lg md:text-lg";

  if (sentTo) {
    return (
      <StepShell key="codigo" title="Digite o código" focusTitle={false}>
        <form onSubmit={enterWithCode} className="space-y-5">
          <p className="break-words">
            Mandamos para <b>{sentTo}</b>. Se não achar, olhe na pasta de spam.
          </p>
          <Campo
            rotulo="Código do e-mail"
            autoFocus
            mascara={mascaraCodigoDeEntrada}
            name="one-time-code"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="ABCD-2345"
            valor={code}
            onValor={setCode}
            className={`${input} font-mono tracking-widest uppercase`}
          />
          <ErroDeEntrada falha={falha} />
          <BigButton type="submit" busy={checking} disabled={busy || !normalizeLoginCode(code)}>
            Entrar
          </BigButton>
          <div>
            <QuietButton type="button" disabled={busy} onClick={() => void sendLink()}>
              {sending ? "Mandando…" : "Mandar outro código"}
            </QuietButton>
            <QuietButton type="button" disabled={busy} onClick={changeEmail}>
              Usar outro e-mail
            </QuietButton>
          </div>
        </form>
      </StepShell>
    );
  }
  return (
    <StepShell key="email" title="Vamos começar" focusTitle={false}>
      <form onSubmit={sendLink} className="space-y-5">
        {linkOffline && <ErrorNote>{LINK_SEM_INTERNET}</ErrorNote>}
        {linkFailed && <ErrorNote>O link do e-mail venceu. Peça um código novo aqui embaixo.</ErrorNote>}
        <Campo
          rotulo={<span className="mb-2 block text-lg">Qual é o seu e-mail?</span>}
          ajuda={<span className="text-base">Vamos mandar um código para você entrar. Não precisa de senha.</span>}
          problema={problemaEmail}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          required
          placeholder="ana@exemplo.com"
          valor={email}
          onValor={setEmail}
          className={input}
        />
        <ErroDeEntrada falha={falha} />
        <BigButton type="submit" busy={sending} disabled={!email.trim()}>
          Receber o código
        </BigButton>
      </form>
    </StepShell>
  );
}

function SignInForm({ linkFailed, linkOffline, linkEmail }: FormProps) {
  const demo = useDemoSignIn();
  const { email, setEmail, code, setCode, checking, sentTo, changeEmail, sending, falha, sendLink, enterWithCode } = useEmailSignIn(linkEmail);
  const [demoEmail, setDemoEmail] = useState("");
  const [demoPassword, setDemoPassword] = useState("");
  const busy = sending || checking || demo.busy;

  const enterDemoTyped = (event: FormEvent) => {
    event.preventDefault();
    void demo.enter({ email: demoEmail, password: demoPassword });
  };

  return (
    <main className="bg-background flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center gap-2">
          <span className="bg-mustard text-sidebar-primary-foreground grid size-9 place-items-center rounded-full text-lg font-bold">
            R
          </span>
          <span className="font-display text-2xl tracking-tight">Ravi</span>
        </div>
        <h1 className="font-display mb-2 text-3xl tracking-tight">Entrar</h1>
        <p className="text-muted-foreground mb-6 text-sm">
          O Ravi cuida do marketing com as suas fotos e mostra qual conversa virou pedido.
        </p>

        <section className="bg-card mb-4 rounded-2xl border p-5">
          <h2 className="mb-1 font-medium">Ver a demonstração</h2>
          <p className="text-muted-foreground mb-4 text-sm">
            Abre o exemplo <b>Bora Comer</b>, compartilhado por quem testa. Os posts aprovados podem sair no Instagram <b>@boracomer.demo</b>.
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
          <AvisoDeErro falha={demo.falha} assunto="ver a demonstração" className="mt-3" />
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
          {linkOffline && !sentTo && (
            <div className="mb-3">
              <ErrorNote>{LINK_SEM_INTERNET}</ErrorNote>
            </div>
          )}
          {linkFailed && !sentTo && (
            <p role="alert" className="bg-muted mb-3 rounded-lg px-3 py-2 text-base">
              Este link não vale mais: ele vence em 20 minutos, só funciona uma vez e um link novo cancela o anterior. Use o
              link ou o código do e-mail mais recente, ou peça um novo abaixo.
            </p>
          )}
          {sentTo ? (
            <div role="status" className="text-sm">
              <p className="mb-2">
                Enviamos um link para <b>{sentTo}</b>. Clique em <b>Entrar agora</b> no e-mail ou digite aqui o código que veio nele.
              </p>
              <form onSubmit={enterWithCode} className="mb-3 flex flex-col gap-2">
                <Campo
                  rotulo="Ou digite o código do e-mail"
                  mascara={mascaraCodigoDeEntrada}
                  name="one-time-code"
                  autoComplete="one-time-code"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="ABCD-2345"
                  valor={code}
                  onValor={setCode}
                  className="font-mono tracking-widest uppercase"
                />
                <Button type="submit" className="max-md:h-11" disabled={busy || !normalizeLoginCode(code)} aria-busy={checking}>
                  {checking ? <Loader2 className="animate-spin" /> : <KeyRound />} Entrar com o código
                </Button>
              </form>
              <p className="text-muted-foreground mb-3">Vale por 20 minutos. Não chegou? Confira o spam.</p>
              <Button variant="outline" size="sm" className="max-md:h-11" onClick={changeEmail}>
                Usar outro e-mail
              </Button>
            </div>
          ) : (
            <form onSubmit={sendLink} className="flex flex-col gap-3">
              <p className="text-muted-foreground text-sm">Sem senha: mandamos um link de acesso para o seu e-mail.</p>
              <Campo
                rotulo="E-mail"
                problema={problemaEmail}
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                required
                placeholder="ana@exemplo.com"
                valor={email}
                onValor={setEmail}
              />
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
          <div className="mt-3">
            <ErroDeEntrada falha={falha} />
          </div>
        </section>

      </div>
    </main>
  );
}
