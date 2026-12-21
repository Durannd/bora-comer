"use client";

import { CircleCheckIcon, InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { Toaster as Sonner, toast, type ToasterProps } from "sonner";
import { useIsMobile } from "@/hooks/use-mobile";

// Erros ficam 6 s na tela (o resto, 4 s). Um patch único cobre todas as chamadas de toast.error do app;
// `data` vem depois, então quem passa `{ id }` (toast de carregamento) ou outra duração continua valendo.
const patched = toast as typeof toast & { __errorPatched?: boolean };
if (!patched.__errorPatched) {
  const original = toast.error;
  patched.error = ((message, data) => original(message, { duration: 6000, ...data })) as typeof toast.error;
  patched.__errorPatched = true;
}

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();
  // No celular o toast aparece no topo: embaixo ele cobria a barra de navegação, o botão do copiloto e o "Concluir".
  const isMobile = useIsMobile();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      // Com uma janela aberta o resto da página não recebe toque; o aviso e o botão dele continuam valendo.
      className="toaster group pointer-events-auto"
      duration={4000}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      {...props}
      position={isMobile ? "top-center" : props.position}
      mobileOffset={isMobile ? { top: 12 } : props.mobileOffset}
    />
  );
};

export { Toaster };
