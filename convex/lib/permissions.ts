// Papéis e permissões (RBAC) do Ravi. Fonte única para o backend (wrappers de tenancy),
// a tela de Equipe e o copiloto (web e WhatsApp): cada ferramenta exige uma capacidade.
//
// Papéis pensados para qualquer pequeno comércio (comida, varejo, serviços):
// - dono: tudo, inclusive chaves/conexões e quem entra na equipe.
// - equipe (Gerente): opera o negócio inteiro, menos o cofre de chaves e a equipe.
// - marketing (Social media): conteúdo de ponta a ponta — mídia, roteiros, edição, aprovação e publicação.
// - atendimento: escuta e reputação — responde avaliações, cuida das ações e ordens de serviço.
// - operacao: quem faz o dia a dia acontecer (produção, estoque, loja, entrega): diário do dia (o que tem/acabou),
//   ordens de serviço e fotos/vídeos dos bastidores.
// - leitura (Sócio/consultor): vê tudo e conversa com o Assistente, sem alterar nada.
// - convidado: visitante legado da demo anônima (mesmo acesso de antes).

export type Role = "dono" | "equipe" | "marketing" | "atendimento" | "operacao" | "leitura" | "convidado";

export type Capability =
  | "dados_ver"
  | "copiloto_usar"
  | "agentes_rodar"
  | "midia_enviar"
  | "midia_apagar"
  | "conteudo_criar"
  | "conteudo_publicar"
  | "avaliacoes_responder"
  | "acoes_gerir"
  | "diario_escrever"
  | "conhecimento_editar"
  | "negocio_editar"
  | "catalogo_editar"
  | "coleta_rodar"
  | "integracoes_gerir"
  | "membros_gerir"
  | "plano_gerir";

export const ROLES: Role[] = ["dono", "equipe", "marketing", "atendimento", "operacao", "leitura", "convidado"];
/** Papéis que o dono pode atribuir na tela de Equipe (convidado é só da demo legada). */
export const ASSIGNABLE_ROLES: Role[] = ["equipe", "marketing", "atendimento", "operacao", "leitura"];

export const ROLE_INFO: Record<Role, { label: string; description: string }> = {
  dono: { label: "Dono", description: "Tudo, inclusive chaves de API, conexões e quem faz parte da equipe." },
  equipe: { label: "Gerente", description: "Opera o negócio inteiro: conteúdo, reputação, plano, agentes e perfil. Não mexe em chaves nem na equipe." },
  marketing: { label: "Social media", description: "Sobe fotos e vídeos, pede roteiros, edita, aprova e publica posts." },
  atendimento: { label: "Atendimento", description: "Lê e responde avaliações, cuida das ações do plano e das ordens de serviço." },
  operacao: { label: "Operação", description: "Quem faz o dia a dia acontecer: anota o que tem e o que acabou, manda fotos e vídeos dos bastidores e acompanha as ordens de serviço." },
  leitura: { label: "Só leitura", description: "Vê todos os dados e conversa com o Assistente, sem alterar nada." },
  convidado: { label: "Convidado da demo", description: "Visitante da demo pública." },
};

const ALL: Capability[] = [
  "dados_ver",
  "copiloto_usar",
  "agentes_rodar",
  "midia_enviar",
  "midia_apagar",
  "conteudo_criar",
  "conteudo_publicar",
  "avaliacoes_responder",
  "acoes_gerir",
  "diario_escrever",
  "conhecimento_editar",
  "negocio_editar",
  "catalogo_editar",
  "coleta_rodar",
  "integracoes_gerir",
  "membros_gerir",
  "plano_gerir",
];

export const ROLE_CAPABILITIES: Record<Role, ReadonlySet<Capability>> = {
  dono: new Set(ALL),
  equipe: new Set(ALL.filter((c) => c !== "integracoes_gerir" && c !== "membros_gerir" && c !== "plano_gerir")),
  marketing: new Set<Capability>([
    "dados_ver",
    "copiloto_usar",
    "agentes_rodar",
    "midia_enviar",
    "midia_apagar",
    "conteudo_criar",
    "conteudo_publicar",
    "diario_escrever",
  ]),
  atendimento: new Set<Capability>(["dados_ver", "copiloto_usar", "avaliacoes_responder", "acoes_gerir", "diario_escrever"]),
  // Operação cuida do que tem e do que acabou: o catálogo vivo da loja é o dia a dia dela.
  operacao: new Set<Capability>(["dados_ver", "copiloto_usar", "midia_enviar", "acoes_gerir", "diario_escrever", "catalogo_editar"]),
  leitura: new Set<Capability>(["dados_ver", "copiloto_usar"]),
  // Mesmo acesso que a demo anônima sempre teve (sem publicar, sem cofre, sem perfil), mais o
  // catálogo/checkout da loja de demonstração: convidado só existe na demo, e mexer nela é o
  // jeito de testar o Ravi Close (a confirmação no cartão continua valendo).
  convidado: new Set<Capability>([
    "dados_ver",
    "copiloto_usar",
    "agentes_rodar",
    "midia_enviar",
    "conteudo_criar",
    "avaliacoes_responder",
    "acoes_gerir",
    "diario_escrever",
    "catalogo_editar",
  ]),
};

export const can = (role: Role, cap: Capability): boolean => ROLE_CAPABILITIES[role]?.has(cap) ?? false;

/** Papéis que têm a capacidade (para os wrappers de tenancy, que recebem uma lista de papéis). */
export const rolesWith = (cap: Capability): Role[] => ROLES.filter((r) => can(r, cap));

export const CAPABILITY_LABEL: Record<Capability, string> = {
  dados_ver: "ver os dados do negócio",
  copiloto_usar: "conversar com o Assistente",
  agentes_rodar: "rodar os agentes",
  midia_enviar: "enviar fotos e vídeos",
  midia_apagar: "apagar mídia da biblioteca",
  conteudo_criar: "criar e editar posts",
  conteudo_publicar: "aprovar e publicar posts",
  avaliacoes_responder: "responder avaliações",
  acoes_gerir: "cuidar das ações do plano e das ordens de serviço",
  diario_escrever: "anotar no diário do dia",
  conhecimento_editar: "editar a base de conhecimento",
  negocio_editar: "editar o perfil e os alertas do negócio",
  catalogo_editar: "atualizar o catálogo da loja e criar checkouts",
  coleta_rodar: "coletar avaliações das fontes",
  integracoes_gerir: "gerenciar chaves e conexões",
  membros_gerir: "gerenciar a equipe",
  plano_gerir: "cuidar do plano",
};

/** Mensagem de recusa (pt-BR) quando falta a capacidade. */
export function deniedMessage(role: Role, cap: Capability): string {
  if (role === "convidado") return "Na demo pública isso fica bloqueado. Crie sua conta para usar com o seu negócio.";
  if (rolesWith(cap).every((r) => r === "dono")) return "Só o dono do negócio pode fazer isso.";
  return `Seu papel (${ROLE_INFO[role].label}) não permite ${CAPABILITY_LABEL[cap]}. Peça ao dono do negócio.`;
}

/** Telefone em E.164 só com dígitos (ex.: 5541999990000), como o WhatsApp manda no webhook. */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  if (!digits) return null;
  // Número brasileiro sem DDI (10 ou 11 dígitos) ganha o 55.
  const withCountry = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  return withCountry.length >= 12 && withCountry.length <= 15 ? withCountry : null;
}
