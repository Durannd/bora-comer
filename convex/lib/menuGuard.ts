// QA2 P-02: produto inventado ("Burger de Angus" num cardápio sem Angus). Puro: roda na Nina, na trava da
// publicação e nos testes.
// Só acusa o padrão "PRATO de SABOR" (ou "PRATO SABOR") em que o sabor/proteína é específico e não aparece
// em lugar nenhum do que o dono cadastrou (cardápio, ofertas, fatos, itens das fotos, pedido dele). Adjetivo
// genérico ("burger artesanal", "hambúrguer suculento", "burger de respeito") e ingrediente comum citado com
// "com" ("com cheddar") ficam de fora: na dúvida, não acusa. Nunca bloqueia, só avisa e pede reescrita.

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

// Nome do prato (cabeça). Sem "pão" (pão de queijo, pão de alho são pratos inteiros) nem "prato".
const HEADS =
  "burgers?|burguers?|hamburgu?(?:er|ers|eres)|smash(?:es)?|lanches?|sanduiches?|pizzas?|pasteis|pastel|esfihas?|milk ?shakes?|shakes?|sorvetes?|acai|bolos?|tortas?|wraps?|tacos?|espetinhos?|marmitas?|hot ?dogs?|cachorros?[ -]quentes?";

// Sabor/proteína/variação específica: é o que faz um item novo.
const FLAVORS = [
  "angus",
  "wagyu",
  "picanha",
  "costela",
  "fraldinha",
  "frango",
  "calabresa",
  "linguica",
  "camarao",
  "salmao",
  "atum",
  "cordeiro",
  "pernil",
  "porco",
  "costelinha",
  "cogumelos?",
  "shitake",
  "falafel",
  "brisket",
  "cupim",
  "maminha",
  "alcatra",
  "mignon",
  "kafta",
  "chocolate",
  "morango",
  "nutella",
  "ovomaltine",
  "pistache",
  "caramelo",
  "maracuja",
  "abacaxi",
  "gorgonzola",
  "provolone",
  "trufad[oa]",
  "veganos?",
  "vegetarian[oa]s?",
  "veggie",
  "triplo",
  "duplo",
  "quadruplo",
];

const ITEM = new RegExp(`\\b(${HEADS})\\s+(?:(?:de|do|da)\\s+)?(${FLAVORS.join("|")})\\b`, "g");

const stem = (w: string) => w.replace(/(oes|aes)$/, "ao").replace(/s$/, "");

/** Itens "prato + sabor" do texto que não estão no catálogo do dono (nomes como aparecem no texto). */
export function unknownMenuItems(text: string, catalog: string[], food = true): string[] {
  if (!food || !text.trim()) return [];
  const known = new Set(
    norm(catalog.join(" "))
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .map(stem),
  );
  const n = norm(text);
  const out: string[] = [];
  for (const m of n.matchAll(ITEM)) {
    if (known.has(stem(m[2]))) continue;
    // Nome original (com acento e maiúscula) do trecho achado: o texto normalizado tem o mesmo tamanho.
    const shown = text.slice(m.index, m.index + m[0].length);
    if (!out.some((o) => norm(o) === norm(shown))) out.push(shown);
  }
  return out;
}

/** Aviso do "Revise" (mesmo formato dos outros avisos da Nina). */
export const unknownItemsWarning = (items: string[]) =>
  items.length ? `fala de ${items.join(", ")}, que não está no cardápio nem nas ofertas` : "";
