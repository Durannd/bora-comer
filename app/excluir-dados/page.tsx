import type { Metadata } from "next";
import { LegalList, LegalPage, LegalSection } from "@/components/app/legal-page";
import { LEGAL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Excluir meus dados",
  description: "Como desconectar o Instagram e pedir a exclusão dos seus dados do Ravi.",
  alternates: { canonical: "/excluir-dados" },
};

export default function ExcluirDadosPage() {
  return (
    <LegalPage title="Excluir meus dados" updatedAt={LEGAL.updatedAt}>
      <LegalSection title="Para desconectar só o Instagram">
        <ol className="list-decimal space-y-2 pl-5">
          <li>Entre no Ravi e abra Ajustes.</li>
          <li>Encontre o Instagram e toque em Remover ou Desconectar.</li>
        </ol>
        <p>A chave de acesso é apagada na hora, e o Ravi para de publicar e de ler a sua conta.</p>
      </LegalSection>

      <LegalSection title="Para apagar tudo">
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            Mande um e-mail para{" "}
            <a href={LEGAL.contactHref} className="underline underline-offset-4">
              {LEGAL.contactLabel}
            </a>{" "}
            com o texto &quot;Quero excluir meus dados&quot;.
          </li>
          <li>Escreva do mesmo e-mail que você usa no Ravi e diga o nome do seu negócio. Nunca mande senha.</li>
          <li>Vamos confirmar que a conta é sua e apagar tudo em até {LEGAL.answerDays} dias. Avisamos você quando terminar.</li>
        </ol>
      </LegalSection>

      <LegalSection title="O que é apagado">
        <LegalList
          items={[
            "Sua conta e os dados do seu negócio.",
            "Fotos, vídeos, posts e resultados guardados no Ravi.",
            "Conversas com o Ravi e as conexões com Instagram, Telegram e WhatsApp.",
          ]}
        />
        <p>
          O que já foi publicado no seu Instagram continua lá. Para remover, apague pelo próprio Instagram. Se a lei exigir que algum
          registro seja mantido, avisamos qual é e por quê.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
