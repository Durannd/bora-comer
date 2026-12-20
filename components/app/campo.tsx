"use client";

import { useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { cursorDepois } from "@/lib/campos";
import { cn } from "@/lib/utils";

type Props = Omit<ComponentProps<typeof Input>, "value" | "onChange" | "onBlur" | "onInvalid"> & {
  /** `null` só quando a tela já tem um `<label>` visível apontando para o `id`. */
  rotulo: ReactNode;
  valor: string;
  onValor: (valor: string) => void;
  ajuda?: ReactNode;
  /** Arruma enquanto digita, sem mexer no lugar do cursor. */
  mascara?: (texto: string) => string;
  /** Arruma ao sair do campo. */
  arrumar?: (texto: string) => string;
  /** O que está errado e como corrigir; `null` quando está certo. Conferido ao sair do campo e ao enviar o formulário. */
  problema?: (texto: string) => string | null;
  /** Classe do bloco inteiro (rótulo, campo e recados). */
  bloco?: string;
};

/** Campo com rótulo sempre à vista, máscara e recado de erro embaixo. Num `<form>`, segura o envio enquanto está errado. */
export function Campo({ rotulo, valor, onValor, ajuda, mascara, arrumar, problema, bloco, id, required, className, ...props }: Props) {
  const gerado = useId();
  const campo = id ?? gerado;
  const ref = useRef<HTMLInputElement>(null);
  const [conferido, setConferido] = useState(false);
  const [cursor, setCursor] = useState<{ pos: number } | null>(null);
  const erro = required && !valor.trim() ? "Preencha este campo." : (problema?.(valor) ?? null);
  const mostrar = conferido && erro !== null;

  useLayoutEffect(() => {
    ref.current?.setCustomValidity(erro ?? "");
  }, [erro]);
  useLayoutEffect(() => {
    if (cursor && document.activeElement === ref.current) ref.current?.setSelectionRange(cursor.pos, cursor.pos);
  }, [cursor]);

  return (
    <div className={cn("min-w-0", bloco)}>
      {rotulo !== null && (
        <label htmlFor={campo} className="mb-1 block text-sm">
          {rotulo}
        </label>
      )}
      <Input
        {...props}
        ref={ref}
        id={campo}
        required={required}
        value={valor}
        aria-invalid={mostrar || undefined}
        aria-describedby={[ajuda && `${campo}-ajuda`, mostrar && `${campo}-erro`].filter(Boolean).join(" ") || undefined}
        className={className}
        onChange={(e) => {
          const el = e.target;
          const novo = mascara ? mascara(el.value) : el.value;
          if (novo !== el.value) {
            const paraFrente = (e.nativeEvent as InputEvent).inputType === "deleteContentForward";
            setCursor({ pos: cursorDepois(el.value, el.selectionStart ?? el.value.length, novo, paraFrente) });
          }
          // Corrigindo: o recado só volta quando a pessoa sair do campo de novo.
          setConferido(false);
          onValor(novo);
        }}
        onBlur={() => {
          const novo = arrumar ? arrumar(valor) : valor;
          if (novo !== valor) onValor(novo);
          // Passar pelo campo vazio não é erro; só o envio cobra o que falta.
          setConferido(Boolean(valor.trim()));
        }}
        onInvalid={(e) => {
          // No lugar do balão do navegador, que some sozinho e às vezes vem em inglês.
          e.preventDefault();
          const el = e.currentTarget;
          setConferido(true);
          el.closest("details")?.setAttribute("open", "");
          if (el.form?.querySelector("input:invalid, textarea:invalid, select:invalid") === el) el.focus();
        }}
      />
      {mostrar && (
        <p id={`${campo}-erro`} role="alert" className="text-destructive mt-1 text-base">
          {erro}
        </p>
      )}
      {ajuda && (
        <p id={`${campo}-ajuda`} className="text-muted-foreground mt-1 text-sm">
          {ajuda}
        </p>
      )}
    </div>
  );
}
