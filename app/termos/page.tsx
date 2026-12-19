import type { Metadata } from "next";
import Link from "next/link";
import { LegalList, LegalPage, LegalSection } from "@/components/app/legal-page";
import { LEGAL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Termos de uso",
  description: "As regras para usar o Ravi, em português simples.",
  alternates: { canonical: "/termos" },
};

export default function TermosPage() {
  return (
    <LegalPage title="Termos de uso" updatedAt={LEGAL.updatedAt}>
      <p>O Ravi é mantido por {LEGAL.owner}. Ao usar o serviço, você concorda com estas regras.</p>
      <LegalSection title="O que o Ravi faz">
        <p>
          O Ravi cria posts e sugestões de resposta para o seu negócio e pode publicar no seu Instagram quando você autoriza. O serviço
          está em fase de teste e hoje é gratuito. Se passar a ser pago, você será avisado antes e decide se quer continuar.
        </p>
      </LegalSection>
      <LegalSection title="O que fica com você">
        <LegalList
          items={[
            "Conferir preços, promoções, horários e outras informações antes de aprovar um post.",
            "Enviar só fotos, vídeos e marcas que você pode usar.",
            "Ter autorização das pessoas que aparecem nas imagens.",
            "Cuidar do acesso ao seu e-mail, Telegram e Instagram.",
            "Seguir as regras do Instagram e dos outros aplicativos conectados.",
          ]}
        />
      </LegalSection>
      <LegalSection title="Seu conteúdo é seu">
        <p>Suas fotos, marca e posts continuam seus. Você só nos permite usar esse material para prestar o serviço a você.</p>
      </LegalSection>
      <LegalSection title="Limites">
        <p>
          O texto feito por inteligência artificial pode ter erros. Não prometemos número de vendas, seguidores ou alcance. O Ravi depende
          de outros serviços e pode ficar fora do ar. Estes termos não tiram nenhum direito que a lei garante a você.
        </p>
      </LegalSection>
      <LegalSection title="Uso proibido">
        <p>Não use o Ravi para enganar pessoas, publicar conteúdo ilegal, enviar spam ou acessar a conta de outra pessoa sem permissão.</p>
      </LegalSection>
      <LegalSection title="Parar de usar">
        <p>
          Você pode parar quando quiser e{" "}
          <Link href="/excluir-dados" className="underline underline-offset-4">
            pedir a exclusão dos seus dados
          </Link>
          . Podemos suspender contas que descumpram estas regras.
        </p>
      </LegalSection>
      <LegalSection title="Dúvidas">
        <p>
          Fale com a gente por{" "}
          <a href={LEGAL.contactHref} target="_blank" rel="noreferrer" className="underline underline-offset-4">
            {LEGAL.contactLabel}
          </a>
          . Veja também a{" "}
          <Link href="/privacidade" className="underline underline-offset-4">
            política de privacidade
          </Link>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
