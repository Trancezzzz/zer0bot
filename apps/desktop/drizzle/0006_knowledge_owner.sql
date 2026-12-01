PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_knowledge_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`bot_id` text NOT NULL,
	`kind` text NOT NULL,
	`path` text NOT NULL,
	`name` text NOT NULL,
	`watched` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`error` text,
	`embed_model` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_knowledge_sources`("id", "bot_id", "kind", "path", "name", "watched", "status", "error", "embed_model", "created_at", "updated_at") SELECT "id", "bot_id", "kind", "path", "name", "watched", "status", "error", "embed_model", "created_at", "updated_at" FROM `knowledge_sources`;--> statement-breakpoint
DROP TABLE `knowledge_sources`;--> statement-breakpoint
ALTER TABLE `__new_knowledge_sources` RENAME TO `knowledge_sources`;--> statement-breakpoint
PRAGMA foreign_keys=ON;