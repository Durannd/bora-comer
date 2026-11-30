import { describe, expect, it } from "vitest";
import {
  LOGIN_CODE_ALPHABET,
  LOGIN_CODE_LENGTH,
  formatLoginCode,
  generateLoginCode,
  loginLinkWithEmail,
  normalizeLoginCode,
  parseLoginLink,
  stripLoginParams,
} from "../convex/lib/authCode";
import { magicLinkHtml, magicLinkText } from "../convex/lib/authEmail";

describe("código de acesso do e-mail", () => {
  it("gera 8 caracteres do alfabeto sem ambíguos", () => {
    for (let i = 0; i < 200; i++) {
      const c = generateLoginCode();
      expect(c).toHaveLength(LOGIN_CODE_LENGTH);
      for (const ch of c) expect(LOGIN_CODE_ALPHABET).toContain(ch);
      expect(c).not.toMatch(/[01OIL]/);
    }
  });

  it("descarta sorteios acima do limite (sem viés de módulo)", () => {
    let call = 0;
    const fill = (buf: Uint32Array) => {
      // Primeira rodada: tudo no topo do intervalo (rejeitado); depois, zeros → primeira letra.
      buf.fill(call++ === 0 ? 0xffffffff : 0);
      return buf;
    };
    expect(generateLoginCode(fill)).toBe(LOGIN_CODE_ALPHABET[0].repeat(LOGIN_CODE_LENGTH));
  });

  it("normaliza o que a pessoa digitou e formata para o e-mail", () => {
    expect(normalizeLoginCode(" abcd-2345 ")).toBe("ABCD2345");
    expect(normalizeLoginCode("ab cd.23_45")).toBe("ABCD2345");
    expect(formatLoginCode("ABCD2345")).toBe("ABCD-2345");
    expect(normalizeLoginCode(formatLoginCode("ABCD2345"))).toBe("ABCD2345");
  });

  it("o link leva o e-mail e é lido de volta; a limpeza tira só code/email", () => {
    const url = loginLinkWithEmail("https://boca.app/novo-negocio?x=1&code=ABCD2345", " Dona@Loja.com ");
    expect(parseLoginLink(new URL(url).search)).toEqual({ code: "ABCD2345", email: "dona@loja.com" });
    expect(stripLoginParams(url)).toBe("/novo-negocio?x=1");
  });

  it("link antigo sem e-mail e URL sem código", () => {
    expect(parseLoginLink("?code=abc")).toEqual({ code: "abc", email: null });
    expect(parseLoginLink("?next=/plano")).toBeNull();
    expect(parseLoginLink("?code=")).toBeNull();
  });

  it("o e-mail traz o botão e o código", () => {
    const html = magicLinkHtml("https://boca.app/?code=ABCD2345&email=a%40b.com", 20, "ABCD-2345");
    expect(html).toContain("Entrar agora");
    expect(html).toContain("ABCD-2345");
    expect(html).toContain("&amp;email=");
    expect(magicLinkText("https://boca.app/?code=X", 20, "ABCD-2345")).toContain("ABCD-2345");
  });
});
