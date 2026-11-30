CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text
);
--> statement-breakpoint
ALTER TABLE `personas` ADD `color` text DEFAULT '#00E5FF' NOT NULL;--> statement-breakpoint
ALTER TABLE `personas` ADD `pinned` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `personas` ADD `sort` integer DEFAULT 0 NOT NULL;