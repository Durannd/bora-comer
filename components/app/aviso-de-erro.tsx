"use client";

import { Mail, RotateCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { entenderErro, precisaDeAjuda, semTenteDeNovo, type Problema } from "@/lib/errors";
import { PLAN_CONTACT, pedirAjuda } from "@/lib/site";
import { cn } from "@/lib/utils";

export type Falha = Problema & { /** Falhas seguidas, contando esta. */ seguidas: number };

/** Guarda o erro da tela e quantas vezes seguidas falhou. `limpar` ao tentar de novo; `deuCerto` zera a conta. */
export function useFalha() {
  const [falha, setFalha] = useState<Falha | null>(null);
  const seguidas = useRef(0);
  const falhou = useCallback((error: unknown, fallback?: string) => {
    const problema = entenderErro(error, fallback);
    if (problema.tipo === "falha" || problema.tipo === "ocupado") seguidas.current += 1;
    setFalha({ ...problema, seguidas: seguidas.current });
    return problema;
  }, []);
  const limpar = useCallback(() => setFalha(null), []);
  const deuCerto = useCallback(() => {
    seguidas.current = 0;
    setFalha(null);
  }, []);
  return { falha, falhou, limpar, deuCerto };
}

/** O contato que já existe no site, com o assunto preenchido. O e-mail aparece escrito: nem todo aparelho abre o botão. */
export function FalarComAEquipe({ assunto }: { assunto: string }) {
  return (
    <div className="grid gap-1">
      <Button asChild variant="outline" className="bg-background h-auto min-h-12 px-4 py-2 text-base whitespace-normal">
        <a href={pedirAjuda(assunto)}>
          <Mail aria-hidden="true" /> Escrever para a equipe do Ravi
        </a>
      </Button>
      <p className="text-center text-sm break-words">{PLAN_CONTACT.label}</p>
    </div>
  );
}

type Props = {
  falha: Falha | null;
  /** O que a pessoa estava fazendo, para o assunto do e-mail (ex.: "fazer um post"). */
  assunto: string;
  /** O que não se perdeu. */
  guardado?: string;
  /** Sem ele, o próprio botão da tela serve para tentar de novo. */
  onTentar?: () => void;
  /** Outra saída da tela (ex.: escolher outra foto). */
  children?: ReactNode;
  className?: string;
};

/** O erro perto do botão: o que aconteceu, o que continua guardado e o próximo passo. */
export function AvisoDeErro({ falha, assunto, guardado, onTentar, children, className }: Props) {
  const say = useRaviVoice();
  if (!falha) return null;
  const ajuda = precisaDeAjuda(falha, falha.seguidas);
  const tentar = onTentar && (falha.tipo === "internet" || ((falha.tipo === "falha" || falha.tipo === "ocupado") && !ajuda));
  return (
    <div role="alert" className={cn("bg-ember-soft/60 text-foreground grid gap-3 rounded-2xl px-4 py-3 text-left text-base leading-relaxed", className)}>
      <div className="space-y-1">
        <p className="font-medium break-words">{say(ajuda ? semTenteDeNovo(falha.texto) : falha.texto)}</p>
        {guardado && <p>{guardado}</p>}
        {ajuda && <p>Já tentamos mais de uma vez, e não é nada que você fez. A equipe do Ravi ajuda você por e-mail.</p>}
      </div>
      {tentar && (
        <Button type="button" variant="outline" className="bg-background min-h-12 text-base" onClick={onTentar}>
          <RotateCw aria-hidden="true" /> Tentar de novo
        </Button>
      )}
      {falha.tipo === "plano" && (
        <Button asChild variant="outline" className="bg-background min-h-12 text-base">
          <Link href="/configuracoes#plano">Ver meu plano</Link>
        </Button>
      )}
      {children}
      {ajuda && <FalarComAEquipe assunto={assunto} />}
    </div>
  );
}
