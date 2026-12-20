import { describe, expect, it } from "vitest";
import {
  arrobaDoInstagram,
  arrumarPreco,
  codigoDeAcessoInteiro,
  cursorDepois,
  mascaraCodigoDeAcesso,
  mascaraCodigoDeEntrada,
  mascaraTelefone,
  mostrarTelefone,
  problemaCodigoDeAcesso,
  problemaEmail,
  problemaInstagram,
  problemaPreco,
  problemaSite,
  problemaTelefone,
  problemaTelefoneLivre,
  telefoneParaGuardar,
} from "../lib/campos";
import { normalizePhone } from "../convex/lib/permissions";

const digitar = (teclas: string, mascara: (t: string) => string) => [...teclas].reduce((v, c) => mascara(v + c), "");

describe("telefone", () => {
  it("monta enquanto digita, celular e fixo", () => {
    expect(digitar("11", mascaraTelefone)).toBe("(11");
    expect(digitar("11952719041", mascaraTelefone)).toBe("(11) 95271-9041");
    expect(digitar("1132710041", mascaraTelefone)).toBe("(11) 3271-0041");
  });

  it.each(["+55 11 95271-9041", "5511952719041", "+55 (11) 95271 9041", "011 95271-9041", "11.95271.9041", " 11 95271-9041 "])("colado: %s", (t) =>
    expect(mascaraTelefone(t)).toBe("(11) 95271-9041"),
  );

  it("digitar com 55 ou +55 na frente dá no mesmo", () => {
    expect(digitar("5511952719041", mascaraTelefone)).toBe("(11) 95271-9041");
    expect(digitar("+5511952719041", mascaraTelefone)).toBe("(11) 95271-9041");
  });

  it("DDD 55 não é confundido com o código do Brasil", () => {
    expect(digitar("55999990000", mascaraTelefone)).toBe("(55) 99999-0000");
    expect(digitar("5532210000", mascaraTelefone)).toBe("(55) 3221-0000");
    expect(mascaraTelefone("+55 55 99999-0000")).toBe("(55) 99999-0000");
  });

  it("não mexe no que não é um telefone só", () => {
    for (const t of ["0800 123 4567", "+351 912 345 678", "(11) 3271-0041 / 95271-9041", "falar com Ana"]) expect(mascaraTelefone(t)).toBe(t);
  });

  it("mostra os números já guardados, inclusive os sem o nono dígito", () => {
    expect(mostrarTelefone("+55 11 95271-9041")).toBe("(11) 95271-9041");
    expect(mostrarTelefone("554199990000")).toBe("(41) 9999-0000");
    expect(mostrarTelefone("5511952719041")).toBe("(11) 95271-9041");
    expect(mostrarTelefone("55999990000")).toBe("(55) 99999-0000");
    expect(mostrarTelefone("")).toBe("");
  });

  it("guarda como o servidor já guardava", () => {
    expect(telefoneParaGuardar("(11) 95271-9041")).toBe("+55 11 95271-9041");
    expect(telefoneParaGuardar("0800 123 4567")).toBe("0800 123 4567");
    expect(normalizePhone("(11) 95271-9041")).toBe("5511952719041");
  });

  it("diz como corrigir", () => {
    expect(problemaTelefone("")).toBeNull();
    expect(problemaTelefone("(11) 95271-9041")).toBeNull();
    expect(problemaTelefone("0800 123 4567")).toBeNull();
    expect(problemaTelefone("(95) 271-9041")).toMatch(/DDD/);
    expect(problemaTelefone("(11) 95271-90411")).toMatch(/a mais/);
    expect(problemaTelefone("(11) 99990-000")).toMatch(/9 números/);
    expect(problemaTelefone("falar com Ana")).not.toBeNull();
    expect(problemaTelefoneLivre("(11) 3271-0041 ou 95271-9041")).toBeNull();
    expect(problemaTelefoneLivre("falar com Ana")).not.toBeNull();
  });
});

describe("cursor", () => {
  it("fica no mesmo número ao editar no meio", () => {
    // "(11) 9|271-9041" com o 5 digitado depois do 9.
    const digitado = "(11) 95271-9041";
    expect(cursorDepois(digitado, 7, mascaraTelefone(digitado))).toBe(7);
    // Apagou o traço: o cursor passa para antes dele, e o próximo apagar tira um número.
    expect(cursorDepois("(11) 952719041", 10, "(11) 95271-9041")).toBe(10);
    // Para a frente, pula o traço em vez de ficar preso.
    expect(cursorDepois("(11) 952719041", 10, "(11) 95271-9041", true)).toBe(11);
    expect(cursorDepois("1195271", 7, "(11) 95271")).toBe(10);
  });
});

describe("códigos", () => {
  it("de entrada", () => {
    expect(digitar("abcd2345", mascaraCodigoDeEntrada)).toBe("ABCD-2345");
    expect(mascaraCodigoDeEntrada("Seu código é ABCD-2345. Vale por 20 minutos.")).toBe("ABCD-2345");
    expect(mascaraCodigoDeEntrada(" abcd 2345 ")).toBe("ABCD-2345");
  });

  it("de acesso", () => {
    expect(digitar("ravia1b2c3d4e5f6", mascaraCodigoDeAcesso)).toBe("RAVI-A1B2-C3D4-E5F6");
    expect(mascaraCodigoDeAcesso("Oi Ana, seu código: ravi-a1b2-c3d4-e5f6 vale 3 meses")).toBe("RAVI-A1B2-C3D4-E5F6");
    expect(codigoDeAcessoInteiro(mascaraCodigoDeAcesso("A1B2 C3D4 E5F6"))).toBe("RAVI-A1B2-C3D4-E5F6");
    expect(problemaCodigoDeAcesso("A1B2-C3D4-E5F6")).toBeNull();
    expect(problemaCodigoDeAcesso("RAVI-A1B2-C3D4")).not.toBeNull();
  });
});

describe("outros campos", () => {
  it("e-mail, site, perfil e preço", () => {
    expect(problemaEmail("ana")).toMatch(/Falta o @/);
    expect(problemaEmail("ana@gmail")).not.toBeNull();
    expect(problemaEmail(" ana@gmail.com ")).toBeNull();
    expect(problemaSite("minhaloja")).not.toBeNull();
    expect(problemaSite("https://www.minhaloja.com.br/cardapio")).toBeNull();
    expect(arrobaDoInstagram("https://www.instagram.com/Minha.Loja/?hl=pt")).toBe("@minha.loja");
    expect(arrobaDoInstagram("minhaloja")).toBe("@minhaloja");
    expect(problemaInstagram("minha loja")).not.toBeNull();
    expect(arrumarPreco("25,9")).toBe("25,90");
    expect(arrumarPreco("R$ 25")).toBe("25,00");
    expect(arrumarPreco("0")).toBe("0,00");
    expect(arrumarPreco("")).toBe("");
    expect(problemaPreco("vinte")).not.toBeNull();
  });
});
