// Máscara e conferência dos campos de texto. Puro: a tela usa em components/app/campo, e o servidor continua validando.
import { LOGIN_CODE_LENGTH, normalizeLoginCode } from "../convex/lib/authCode";
import { parseBrlCents } from "../convex/lib/catalog";
import { formatPhone } from "../convex/lib/onboardingProfile";

const digitos = (t: string) => t.replace(/\D/g, "");
/** Celular com DDD (11 números, o terceiro é 9) ou fixo com DDD (10 números, o terceiro vai de 2 a 5). */
const NACIONAL = /^[1-9][1-9](9\d{8}|[2-5]\d{7})$/;
const SERVICO = /^0(800|300|500)/;
const SO_TELEFONE = /^\+?[\d\s().-]*$/;

function separar(d: string, meio: number): string {
  if (!d) return "";
  const [, ddd, resto] = /^(\d{1,2})(\d*)$/.exec(d)!;
  if (!resto) return `(${ddd}`;
  return resto.length > meio ? `(${ddd}) ${resto.slice(0, meio)}-${resto.slice(meio)}` : `(${ddd}) ${resto}`;
}

/**
 * Telefone enquanto digita ou cola: "(11) 95271-9041". O 55 e o 0 da frente só saem quando o resto é um número
 * completo: 55 também é DDD. Recado junto ("falar com Ana"), número de fora do país e 0800 ficam como foram escritos.
 */
export function mascaraTelefone(texto: string): string {
  if (!SO_TELEFONE.test(texto)) return texto;
  const d = digitos(texto);
  const semFrente = /^(55|0)/.test(d) ? d.replace(/^(55|0)/, "") : "";
  if (NACIONAL.test(semFrente)) return separar(semFrente, semFrente[2] === "9" ? 5 : 4);
  if (texto.trim().startsWith("+") || d.startsWith("0")) return texto;
  return separar(d, d[2] === "9" ? 5 : 4);
}

/** Telefone guardado, para mostrar no campo. Os antigos, sem o nono dígito, também ganham os parênteses. */
export function mostrarTelefone(guardado: string): string {
  if (!SO_TELEFONE.test(guardado)) return guardado;
  const d = digitos(guardado);
  const n = /^55\d{10,11}$/.test(d) ? d.replace(/^55/, "") : d;
  return /^[1-9][1-9]\d{8,9}$/.test(n) ? separar(n, n.length - 6) : guardado;
}

export function problemaTelefone(texto: string): string | null {
  const t = texto.trim();
  if (!t) return null;
  const d = digitos(t);
  if (!SO_TELEFONE.test(t)) return "Escreva só o número, com DDD. Exemplo: (11) 95271-9041.";
  if (NACIONAL.test(d)) return null;
  if (SERVICO.test(d)) return d.length >= 10 && d.length <= 11 ? null : "Confira o número: faltou ou sobrou algum.";
  if (t.startsWith("+") && !d.startsWith("55")) return d.length >= 8 && d.length <= 15 ? null : "Confira o número: faltou ou sobrou algum.";
  if (/^[1-9][1-9][6-9]\d{7}$/.test(d)) return "Celular tem 9 números depois do DDD. Exemplo: (11) 95271-9041.";
  if (d.length < 10) return "Faltou número. Escreva o DDD e o telefone, como (11) 95271-9041.";
  if (d.length > 11) return "Tem número a mais. O certo é o DDD e o telefone, como (11) 95271-9041.";
  return "Confira o DDD e o número. Exemplo: (11) 95271-9041.";
}

/** Telefone que a loja divulga: aceita também um recado ou dois números, desde que tenha um número ali. */
export const problemaTelefoneLivre = (texto: string): string | null =>
  texto.trim() && !SO_TELEFONE.test(texto.trim()) ? (digitos(texto).length >= 8 ? null : "Faltou o número. Exemplo: (11) 95271-9041.") : problemaTelefone(texto);

const emGrupos = (codigo: string, grupos: number) => (codigo.match(/.{1,4}/g) ?? []).filter((_, i) => i < grupos).join("-");

/** Código do e-mail: "ABCD-2345". Colado junto com a frase, fica só o código. */
export function mascaraCodigoDeEntrada(texto: string): string {
  const naFrase = /\b([A-Z2-9]{4})[-\s]([A-Z2-9]{4})\b/.exec(texto);
  const limpo = naFrase ? naFrase[1] + naFrase[2] : normalizeLoginCode(texto).replace(/[^A-Z0-9]/g, "");
  return emGrupos(limpo, LOGIN_CODE_LENGTH / 4);
}

/** Código de acesso: "RAVI-XXXX-XXXX-XXXX". Aceita colado com a frase em volta, sem traço ou em minúscula. */
export function mascaraCodigoDeAcesso(texto: string): string {
  const alto = texto.toUpperCase();
  const naFrase = /RAVI(?:[-\s]*[A-Z0-9]{4}){3}(?![A-Z0-9])/.exec(alto);
  return emGrupos((naFrase ? naFrase[0] : alto).replace(/[^A-Z0-9]/g, ""), 4);
}

export function problemaCodigoDeAcesso(texto: string): string | null {
  if (!texto.trim()) return null;
  return /^RAVI(-[A-Z0-9]{4}){3}$/.test(codigoDeAcessoInteiro(texto)) ? null : "O código está incompleto. Ele começa com RAVI e tem mais três grupos de quatro letras ou números.";
}

/** Quem digita só os três grupos finais também entra. */
export const codigoDeAcessoInteiro = (texto: string): string => (/^(?!RAVI)[A-Z0-9]{4}(-[A-Z0-9]{4}){2}$/.test(texto) ? `RAVI-${texto}` : texto);

export function problemaEmail(texto: string): string | null {
  const t = texto.trim();
  if (!t) return null;
  if (!t.includes("@")) return "Falta o @ no e-mail. Exemplo: ana@gmail.com.";
  return /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(t) ? null : "Confira o e-mail, parece que falta um pedaço. Exemplo: ana@gmail.com.";
}

export function problemaSite(texto: string): string | null {
  const t = texto.trim().replace(/^https?:\/\//i, "");
  return !t || /^[^\s/]+\.[^\s/.]{2,}(\/\S*)?$/.test(t) ? null : "Confira o endereço do site. Exemplo: www.minhaloja.com.br.";
}

/** "https://instagram.com/Minha.Loja/" e "minha.loja" viram "@minha.loja". */
export function arrobaDoInstagram(texto: string): string {
  const t = texto.trim().toLowerCase();
  const nome = t.replace(/^(https?:\/\/)?(www\.)?instagram\.com\//, "").replace(/[/?#].*$/, "").replace(/^@+/, "");
  return /^[a-z0-9._]{2,30}$/.test(nome) ? `@${nome}` : texto;
}

export const problemaInstagram = (texto: string): string | null =>
  !texto.trim() || /^@[a-z0-9._]{2,30}$/.test(arrobaDoInstagram(texto)) ? null : "Escreva o nome do perfil, sem espaço. Exemplo: @minhaloja.";

export const precoEmTexto = (centavos: number | undefined): string => (centavos === undefined ? "" : (centavos / 100).toFixed(2).replace(".", ","));

export const problemaPreco = (texto: string): string | null => (!texto.trim() || parseBrlCents(texto) !== null ? null : "Escreva só o valor, como 25 ou 25,90.");

/** "25,9" vira "25,90": a pessoa vê o valor que vai ser guardado. */
export const arrumarPreco = (texto: string): string => (texto.trim() && precoEmTexto(parseBrlCents(texto) ?? undefined)) || texto;

export const problemaInteiro = (texto: string): string | null => (/^\s*\d*\s*$/.test(texto) ? null : "Use só números inteiros, como 12.");

const contar = (t: string) => t.replace(/[^\p{L}\p{N}]/gu, "").length;

/**
 * Onde fica o cursor depois da máscara: com as mesmas letras e números à direita. Apagando para a frente, ele passa
 * do sinal (parêntese, traço), senão ficaria preso.
 */
export function cursorDepois(digitado: string, cursor: number, novo: string, apagandoParaFrente = false): number {
  const aDireita = contar(digitado.slice(cursor));
  if (!aDireita) return novo.length;
  let pos = novo.length;
  while (pos > 0 && contar(novo.slice(pos)) < aDireita) pos -= 1;
  if (!apagandoParaFrente) while (pos > 0 && contar(novo.slice(pos - 1)) === aDireita) pos -= 1;
  return pos;
}

/** O formato que o servidor já guarda ("+55 11 95271-9041"); recado, 0800 e número de fora ficam como foram escritos. */
export const telefoneParaGuardar = (texto: string): string => (NACIONAL.test(digitos(texto)) && SO_TELEFONE.test(texto.trim()) ? formatPhone(texto) : texto.trim());
