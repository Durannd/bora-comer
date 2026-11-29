"use client";

import { use } from "react";
import { MercadoPage } from "@/components/sections/mercado";
import { OportunidadesPage } from "@/components/sections/oportunidades";
import { TendenciasPage } from "@/components/sections/tendencias";
import { VisibilidadePage } from "@/components/sections/visibilidade";

/**
 * Inteligência = Oportunidades (padrão) + as abas Nas IAs, Concorrentes e Tendências (`?aba=`). As rotas
 * antigas /visibilidade, /mercado e /tendencias redirecionam para cá.
 */
export default function InteligenciaPage({ searchParams }: { searchParams: Promise<{ aba?: string | string[] }> }) {
  const { aba } = use(searchParams);
  if (aba === "ias") return <VisibilidadePage />;
  if (aba === "concorrentes") return <MercadoPage />;
  if (aba === "tendencias") return <TendenciasPage />;
  return <OportunidadesPage />;
}
