// Textos que o dono lê não usam travessão (— ou –): a revisão de clareza trocou por ponto, vírgula ou
// dois-pontos. Lê os arquivos com o compilador do TypeScript e olha só strings e texto de JSX; comentários
// e um "—" sozinho (valor vazio num número) ficam de fora.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");
const DIRS = ["app", "components", "lib", "hooks", "convex"];

function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules" && e.name !== "_generated") files(p, out);
    } else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

function dashedStrings(file: string): string[] {
  const text = fs.readFileSync(file, "utf8");
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
      const t = node.text;
      // "—" sozinho só vale como valor vazio (string/JSX); entre substituições (`${a} — ${b}`) é travessão (M4).
      const lone = /^\s*[—–]\s*$/.test(t) && !ts.isTemplateMiddle(node);
      if (/[—–]/.test(t) && !lone) {
        const { line } = src.getLineAndCharacterOfPosition(node.getStart(src));
        found.push(`${path.relative(ROOT, file)}:${line + 1}: ${t.trim().slice(0, 80)}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
  return found;
}

describe("textos sem travessão", () => {
  it("nenhuma string de UI, mensagem ou prompt usa — ou –", () => {
    const all = DIRS.flatMap((d) => files(path.join(ROOT, d))).flatMap(dashedStrings);
    expect(all).toEqual([]);
  }, 60_000); // lê ~400 arquivos com o parser do TypeScript: com a suíte inteira em paralelo passa de 5 s
});

describe("plainText: texto da IA mostrado ao dono", () => {
  it("troca travessão por vírgula e gap por pontos a melhorar", async () => {
    const { plainText } = await import("../lib/plain-text");
    expect(plainText("Entrega atrasa — e isso pesa")).toBe("Entrega atrasa, e isso pesa");
    expect(plainText("Os gaps da casa")).toBe("Os pontos a melhorar da casa");
  });
});
