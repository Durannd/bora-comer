"use client";

import { useFeature } from "@/hooks/use-business";
import { asRavi } from "@/lib/ravi-voice";

/**
 * Texto que cita os agentes. Com `nomes_agentes` ligada, sai como está; desligada, quem fala é "o Ravi"
 * (ou sai `simple`, quando só trocar o nome não basta).
 */
export function useRaviVoice(): (text: string, simple?: string) => string {
  const names = useFeature("nomes_agentes");
  return (text, simple) => (names ? text : (simple ?? asRavi(text)));
}
