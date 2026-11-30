// Código de acesso do e-mail (link mágico + código para digitar). Puro: usado pelo provider do Convex
// Auth (gera e monta o link) e pela tela de entrada (normaliza o que a pessoa digitou e lê o link).
//
// O mesmo código serve para os dois caminhos e SEMPRE é trocado junto com o e-mail
// (signIn("resend", { email, code })): assim o link funciona em qualquer navegador (não depende do
// verifier do navegador que pediu) e o limite de tentativas erradas por e-mail do Convex Auth vale.

/** Sem 0/O, 1/I/L: fácil de ler no celular e de digitar. 31 símbolos ^ 8 ≈ 8,5 × 10^11 combinações. */
export const LOGIN_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const LOGIN_CODE_LENGTH = 8;

type RandomFill = (buf: Uint32Array) => Uint32Array;
const cryptoFill: RandomFill = (buf) => crypto.getRandomValues(buf);

/** Código novo, uniforme no alfabeto (rejeita sobras para não enviesar o módulo). */
export function generateLoginCode(fill: RandomFill = cryptoFill): string {
  const n = LOGIN_CODE_ALPHABET.length;
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  let out = "";
  while (out.length < LOGIN_CODE_LENGTH) {
    const buf = fill(new Uint32Array(LOGIN_CODE_LENGTH));
    for (const x of buf) {
      if (x >= limit) continue;
      out += LOGIN_CODE_ALPHABET[x % n];
      if (out.length === LOGIN_CODE_LENGTH) break;
    }
  }
  return out;
}

/** O que a pessoa digitou → o código guardado (maiúsculas, sem espaço, hífen ou ponto). */
export function normalizeLoginCode(input: string): string {
  return input.toUpperCase().replace(/[\s.\-_]/g, "");
}

/** "ABCD2345" → "ABCD-2345" (só para mostrar no e-mail). */
export function formatLoginCode(code: string): string {
  return code.length === LOGIN_CODE_LENGTH ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** Acrescenta o e-mail ao link (`?code=`) gerado pelo Convex Auth. */
export function loginLinkWithEmail(url: string, email: string): string {
  const u = new URL(url);
  u.searchParams.set("email", email.trim().toLowerCase());
  return u.toString();
}

/** Lê `?code=` (e `?email=`) da URL de chegada; null quando não é um link de acesso. */
export function parseLoginLink(search: string): { code: string; email: string | null } | null {
  const params = new URLSearchParams(search);
  const code = params.get("code")?.trim();
  if (!code) return null;
  const email = params.get("email")?.trim().toLowerCase() || null;
  return { code, email };
}

/** A URL sem os parâmetros do link de acesso (para não reaproveitar o código ao recarregar). */
export function stripLoginParams(href: string): string {
  const u = new URL(href);
  u.searchParams.delete("code");
  u.searchParams.delete("email");
  return `${u.pathname}${u.search}${u.hash}`;
}
