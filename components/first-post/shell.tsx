"use client";

import { Loader2 } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Dentro de "Fazer um post" a tela já tem moldura e botão de fechar: o passo vem sem a marca e sem a altura cheia. */
export const DentroDoFluxo = createContext(false);

/** Uma tela = uma decisão: título grande, uma frase e os botões, na largura de um celular. */
export function StepShell({ title, children, focusTitle = true }: { title: string; children: ReactNode; focusTitle?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  // Tela nova: o leitor de tela começa pelo título (a página não recarrega entre os passos).
  useEffect(() => {
    if (focusTitle) ref.current?.focus();
  }, [focusTitle, title]);
  if (useContext(DentroDoFluxo)) {
    return (
      <section className="mx-auto w-full max-w-md px-5 pt-2 pb-10" aria-labelledby="passo-titulo">
        <h2 ref={ref} id="passo-titulo" tabIndex={-1} className="font-display mb-4 text-3xl leading-tight tracking-tight break-words outline-none">
          {title}
        </h2>
        <div className="space-y-5 text-lg leading-relaxed">{children}</div>
      </section>
    );
  }
  return (
    <main className="bg-background text-foreground flex min-h-dvh flex-col items-center px-5 py-8 sm:justify-center">
      <div className="w-full max-w-md">
        <p className="font-display mb-10 flex items-center gap-2 text-xl tracking-tight">
          <span className="bg-mustard text-sidebar-primary-foreground grid size-8 place-items-center rounded-full text-base font-bold" aria-hidden="true">
            R
          </span>
          Ravi
        </p>
        <h1 ref={ref} id="passo-titulo" tabIndex={-1} className="font-display mb-4 text-3xl leading-tight tracking-tight break-words outline-none sm:text-4xl">
          {title}
        </h1>
        <div className="space-y-5 text-lg leading-relaxed">{children}</div>
      </div>
    </main>
  );
}

const BIG = "h-auto min-h-14 w-full rounded-2xl px-5 py-3 text-lg whitespace-normal [&_svg:not([class*='size-'])]:size-5";

/** Botão principal da tela (um só). */
export function BigButton({ busy, children, className, disabled, ...props }: ComponentProps<typeof Button> & { busy?: boolean }) {
  return (
    <Button className={cn(BIG, "bg-ember hover:bg-ember/90 text-white", className)} disabled={disabled || busy} aria-busy={busy} {...props}>
      {busy ? (
        <>
          <Loader2 className="animate-spin" aria-hidden="true" /> {children}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

export function SecondButton({ className, ...props }: ComponentProps<typeof Button>) {
  return <Button variant="outline" className={cn(BIG, className)} {...props} />;
}

/** "Fazer depois", "Voltar": discreto, mas com a mesma área de toque. */
export function QuietButton({ className, ...props }: ComponentProps<typeof Button>) {
  return <Button variant="ghost" className={cn(BIG, "min-h-12 underline underline-offset-4", className)} {...props} />;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="bg-ember-soft/60 rounded-2xl px-4 py-3 text-base">
      {children}
    </p>
  );
}

export function Waiting({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="bg-card flex items-center gap-4 rounded-2xl border p-5">
      <Loader2 className="text-ember size-8 shrink-0 animate-spin" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

/** Segundos desde que a tela começou a esperar (para nunca deixar girando para sempre). */
export function useSeconds(): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 3000);
    return () => clearInterval(timer);
  }, []);
  return seconds;
}
