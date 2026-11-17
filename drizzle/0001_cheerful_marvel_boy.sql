CREATE TABLE `cotas_pesquisa` (
	`periodo` text PRIMARY KEY NOT NULL,
	`quantidade` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `pesquisas` (
	`id` text PRIMARY KEY NOT NULL,
	`investigacao_id` text NOT NULL,
	`estado` text DEFAULT 'processando' NOT NULL,
	`resumo` text,
	`localizacao` text,
	`cardapio` text,
	`pontos_positivos` text,
	`pontos_atencao` text,
	`referencias` text,
	`erro` text,
	`criado_em` text NOT NULL,
	`atualizado_em` text NOT NULL,
	FOREIGN KEY (`investigacao_id`) REFERENCES `investigacoes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pesquisas_investigacao_id_unique` ON `pesquisas` (`investigacao_id`);