"use client";

import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import { selectBusiness } from "@/hooks/use-business";
import { readAcquisition } from "@/lib/acquisition";
import { nextQuestion, readDraft, writeDraft, type Draft } from "@/lib/first-post";
import { BigButton, QuietButton, StepShell } from "./shell";

const QUESTIONS: Array<{ key: keyof Draft; title: string; example: string; max: number; autoComplete: string }> = [
  { key: "name", title: "Qual é o nome do seu negócio?", example: "Exemplo: Doces da Ana", max: 60, autoComplete: "organization" },
  { key: "niche", title: "O que você vende ou faz?", example: "Exemplo: bolos, roupas, corte de cabelo", max: 80, autoComplete: "off" },
  { key: "city", title: "Em que cidade fica?", example: "Exemplo: Curitiba, PR", max: 60, autoComplete: "address-level2" },
];

/** Três perguntas, uma por tela. O resto do perfil fica para depois, em Ajustes. */
export function Questions() {
  const create = useMutation(api.tenancy.createBusiness);
  const [draft, setDraft] = useState<Draft>(readDraft);
  const [index, setIndex] = useState(() => QUESTIONS.findIndex((q) => q.key === nextQuestion(draft)));
  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar } = useFalha();
  const q = QUESTIONS[index];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !draft[q.key].trim()) return;
    writeDraft(draft);
    limpar();
    if (index < QUESTIONS.length - 1) {
      setIndex(index + 1);
      return;
    }
    setBusy(true);
    try {
      // Bairro é opcional no servidor: vai vazio, sem chutar.
      const id = await create({ ...draft, neighborhood: "", acquisition: readAcquisition() });
      writeDraft(null);
      // A tela troca sozinha quando o negócio novo chega na lista.
      selectBusiness(id);
    } catch (e) {
      falhou(e, "Não consegui salvar agora. Tente de novo.");
      setBusy(false);
    }
  };

  return (
    <StepShell key={q.key} title={q.title} focusTitle={false}>
      <form onSubmit={submit} className="space-y-5">
        <Input
          autoFocus
          aria-labelledby="passo-titulo"
          aria-describedby="passo-exemplo"
          name={q.key}
          autoComplete={q.autoComplete}
          enterKeyHint="next"
          required
          maxLength={q.max}
          value={draft[q.key]}
          onChange={(e) => setDraft({ ...draft, [q.key]: e.target.value })}
          disabled={busy}
          className="bg-card h-14 rounded-2xl px-4 text-lg md:text-lg"
        />
        <p id="passo-exemplo" className="text-muted-foreground text-base">
          {q.example}
        </p>
        <AvisoDeErro falha={falha} assunto="cadastrar meu negócio" guardado="O que você respondeu continua guardado." />
        <BigButton type="submit" busy={busy} disabled={!draft[q.key].trim()}>
          Continuar
        </BigButton>
        {index > 0 && (
          <QuietButton type="button" disabled={busy} onClick={() => setIndex(index - 1)}>
            Voltar
          </QuietButton>
        )}
      </form>
    </StepShell>
  );
}
