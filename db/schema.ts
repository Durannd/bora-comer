import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const investigacoes = sqliteTable("investigacoes", {
  id: text("id").primaryKey(),
  restaurante: text("restaurante").notNull(),
  cidade: text("cidade").notNull(),
  etapa: text("etapa").notNull().default("fila"),
  criadoEm: text("criado_em").notNull(),
  atualizadoEm: text("atualizado_em").notNull(),
});

export const fontes = sqliteTable("fontes", {
  id: text("id").primaryKey(),
  investigacaoId: text("investigacao_id").notNull().references(() => investigacoes.id),
  plataforma: text("plataforma").notNull(),
  url: text("url").notNull(),
  observacao: text("observacao").notNull(),
  sentimento: text("sentimento").notNull(),
  permissao: text("permissao").notNull(),
  criadoEm: text("criado_em").notNull(),
});

export const atividades = sqliteTable("atividades", {
  id: text("id").primaryKey(),
  investigacaoId: text("investigacao_id"),
  agente: text("agente").notNull(),
  descricao: text("descricao").notNull(),
  criadoEm: text("criado_em").notNull(),
});

export const integracoes = sqliteTable("integracoes", {
  chave: text("chave").primaryKey(),
  conectado: integer("conectado", { mode: "boolean" }).notNull().default(false),
  atualizadoEm: text("atualizado_em"),
});
