// Campos de apresentação do catálogo vivo: categoria, ordenação e destaque usados pela vitrine.
// São dados públicos por natureza; nunca colocar observação interna ou fornecedor aqui.
import { corta } from "./text";

export type CatalogPresentation = {
  category?: string;
  sortOrder?: number;
  featured?: boolean;
  tags?: string[];
};

const MAX_CATEGORY = 60;
const MAX_TAG = 32;
const MAX_TAGS = 4;

export function cleanCategory(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = corta(value.replace(/\s+/g, " ").trim(), MAX_CATEGORY);
  return cleaned || undefined;
}

export function cleanTags(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const tags = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => corta(item.replace(/\s+/g, " ").trim(), MAX_TAG))
    .filter(Boolean)
    .filter((item, index, all) => all.findIndex((other) => other.toLowerCase() === item.toLowerCase()) === index)
    .slice(0, MAX_TAGS);
  return tags.length ? tags : undefined;
}

export function cleanSortOrder(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(9999, Math.round(value)));
}

export function normalizeCatalogPresentation(input: {
  category?: unknown;
  sortOrder?: unknown;
  featured?: unknown;
  tags?: unknown;
}): CatalogPresentation {
  return {
    ...(cleanCategory(input.category) ? { category: cleanCategory(input.category) } : {}),
    ...(cleanSortOrder(input.sortOrder) !== undefined ? { sortOrder: cleanSortOrder(input.sortOrder) } : {}),
    ...(input.featured === true ? { featured: true } : {}),
    ...(cleanTags(input.tags) ? { tags: cleanTags(input.tags) } : {}),
  };
}

type Sortable = {
  name: string;
  featured?: boolean;
  sortOrder?: number;
  createdAt?: number;
};

/** Destaques primeiro; depois ordem manual; depois mais recentes; nome desempata para estabilidade. */
export function compareCatalogPresentation<T extends Sortable>(a: T, b: T): number {
  const featured = Number(Boolean(b.featured)) - Number(Boolean(a.featured));
  if (featured) return featured;
  const ao = a.sortOrder;
  const bo = b.sortOrder;
  if (ao !== undefined || bo !== undefined) return (ao ?? 9999) - (bo ?? 9999);
  const created = (b.createdAt ?? 0) - (a.createdAt ?? 0);
  if (created) return created;
  return a.name.localeCompare(b.name, "pt-BR");
}

/** Categoria de exibição sem inventar taxonomia: só usa o que o dono cadastrou. */
export function catalogGroups<T extends { name: string; category?: string }>(items: T[]): Array<{ category?: string; items: T[] }> {
  const sorted = [...items].sort(compareCatalogPresentation);
  if (!sorted.some((item) => item.category)) return [{ items: sorted }];
  const groups = new Map<string, { category?: string; items: T[] }>();
  for (const item of sorted) {
    const key = item.category ?? "";
    const group = groups.get(key) ?? { ...(key ? { category: key } : {}), items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}
