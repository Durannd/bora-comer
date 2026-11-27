"use client";

import { useState, useSyncExternalStore } from "react";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getAdminToken, setAdminToken } from "@/lib/admin-token";

/** Campo para liberar ações de administrador (salvar chaves, sincronizar, resetar) na demo pública. */
export function AdminTokenField() {
  const [value, setValue] = useState("");
  const [version, setVersion] = useState(0);
  const saved = useSyncExternalStore(
    subscribe,
    () => Boolean(getAdminToken()) && version >= 0,
    () => false,
  );

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <KeyRound className="size-4" /> Acesso de administrador
        <span className={saved ? "text-emerald-600 text-xs" : "text-muted-foreground text-xs"}>
          {saved ? "· ativo neste navegador" : "· desativado"}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Na demo pública, salvar chaves, sincronizar fontes e mudar o negócio exigem um token de administrador. A equipe do Boca a Boca
        entrega o token para quem opera a demo; quem só está olhando não precisa dele. Ele fica guardado só neste navegador.
      </p>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setAdminToken(value);
          setVersion((n) => n + 1);
          setValue("");
          toast.success(value.trim() ? "Acesso de administrador ativado" : "Acesso removido");
        }}
      >
        <Input
          type="password"
          autoComplete="off"
          aria-label="Token de administrador"
          placeholder="Cole o token"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button type="submit" variant="outline">
          {value.trim() ? "Salvar" : saved ? "Remover" : "Salvar"}
        </Button>
      </form>
    </div>
  );
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}
