// Checklist de primeiro uso: regras puras para testar o que liga/desliga cada passo.
import { verticalProfile, type BusinessType } from "./vertical";

export type ActivationStep = {
  key: "perfil" | "fontes" | "midia" | "plano";
  title: string;
  detail: string;
  done: boolean;
  href?: string;
  cta?: string;
  runCycle?: boolean;
};

export function activationSteps(input: {
  business: { businessType?: BusinessType | null; niche?: string | null; menuHighlights: string[] };
  signalTotal: number;
  sourcesSynced: boolean;
  mediaReady: number;
  actionCount: number;
}): ActivationStep[] {
  const vertical = verticalProfile(input.business);
  return [
    {
      key: "perfil",
      title: `Conte quais ${vertical.itemPlural} você vende`,
      detail: "Cadastre ao menos 1 destaque em Negócio. É isso que orienta posts, respostas e visibilidade em IA.",
      done: input.business.menuHighlights.length >= 1,
      href: "/configuracoes",
      cta: "Completar perfil",
    },
    {
      key: "fontes",
      title: "Traga avaliações reais",
      detail: "Comece pelo Google em Negócio → Conectar fontes. Se a chave da equipe estiver configurada, basta clicar em “Sincronizar tudo”.",
      done: input.signalTotal > 0 || input.sourcesSynced,
      href: "/configuracoes#conectar-fontes",
      cta: "Conectar fontes",
    },
    {
      key: "midia",
      title: "Suba fotos e vídeos reais",
      detail: `No celular já vale: close de ${vertical.itemSingular}, bastidor, equipe e fachada. A Nina analisa sozinha.`,
      done: input.mediaReady > 0,
      href: "/estudio",
      cta: "Abrir estúdio",
    },
    {
      key: "plano",
      title: "Gere o primeiro plano",
      detail: "Os agentes já usam mercado e tendências; as avaliações deixam o plano ainda mais certeiro.",
      done: input.actionCount > 0,
      runCycle: true,
    },
  ];
}
