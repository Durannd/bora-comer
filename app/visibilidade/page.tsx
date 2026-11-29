import { redirect } from "next/navigation";
import { OLD_ROUTES } from "@/lib/nav";

// Rota antiga: a tela agora mora em outro lugar (ver OLD_ROUTES em lib/nav). O link continua valendo.
export default function Page() {
  redirect(OLD_ROUTES["/visibilidade"]);
}
