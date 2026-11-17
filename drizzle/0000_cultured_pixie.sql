CREATE TABLE `atividades` (
	`id` text PRIMARY KEY NOT NULL,
	`investigacao_id` text,
	`agente` text NOT NULL,
	`descricao` text NOT NULL,
	`criado_em` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fontes` (
	`id` text PRIMARY KEY NOT NULL,
	`investigacao_id` text NOT NULL,
	`plataforma` text NOT NULL,
	`url` text NOT NULL,
	`observacao` text NOT NULL,
	`sentimento` text NOT NULL,
	`permissao` text NOT NULL,
	`criado_em` text NOT NULL,
	FOREIGN KEY (`investigacao_id`) REFERENCES `investigacoes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `integracoes` (
	`chave` text PRIMARY KEY NOT NULL,
	`conectado` integer DEFAULT false NOT NULL,
	`atualizado_em` text
);
--> statement-breakpoint
CREATE TABLE `investigacoes` (
	`id` text PRIMARY KEY NOT NULL,
	`restaurante` text NOT NULL,
	`cidade` text NOT NULL,
	`etapa` text DEFAULT 'fila' NOT NULL,
	`criado_em` text NOT NULL,
	`atualizado_em` text NOT NULL
);
