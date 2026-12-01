CREATE TABLE `sync_changes` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`entity_id` text NOT NULL,
	`deleted` integer DEFAULT false NOT NULL,
	`changed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sync_flags` (
	`id` integer PRIMARY KEY NOT NULL,
	`applying` integer DEFAULT false NOT NULL
);

--> statement-breakpoint
INSERT INTO sync_flags (id, applying) VALUES (0, 0);
--> statement-breakpoint
CREATE TRIGGER sync_personas_insert AFTER INSERT ON personas WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('bot', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_personas_update AFTER UPDATE ON personas WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('bot', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_personas_delete AFTER DELETE ON personas WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('bot', OLD.id, 1, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) SELECT 'bot', id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER) FROM personas;
--> statement-breakpoint
CREATE TRIGGER sync_conversations_insert AFTER INSERT ON conversations WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('conversation', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_conversations_update AFTER UPDATE ON conversations WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('conversation', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_conversations_delete AFTER DELETE ON conversations WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('conversation', OLD.id, 1, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) SELECT 'conversation', id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER) FROM conversations;
--> statement-breakpoint
CREATE TRIGGER sync_messages_insert AFTER INSERT ON messages WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('conversation', NEW.conversation_id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_messages_update AFTER UPDATE ON messages WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('conversation', NEW.conversation_id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_messages_delete AFTER DELETE ON messages WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('conversation', OLD.conversation_id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_projects_insert AFTER INSERT ON projects WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('project', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_projects_update AFTER UPDATE ON projects WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('project', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_projects_delete AFTER DELETE ON projects WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('project', OLD.id, 1, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) SELECT 'project', id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER) FROM projects;
--> statement-breakpoint
CREATE TRIGGER sync_prompts_insert AFTER INSERT ON prompts WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('prompt', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_prompts_update AFTER UPDATE ON prompts WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('prompt', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_prompts_delete AFTER DELETE ON prompts WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('prompt', OLD.id, 1, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) SELECT 'prompt', id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER) FROM prompts;
--> statement-breakpoint
CREATE TRIGGER sync_memories_insert AFTER INSERT ON memories WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('memory', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_memories_update AFTER UPDATE ON memories WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('memory', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_memories_delete AFTER DELETE ON memories WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('memory', OLD.id, 1, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) SELECT 'memory', id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER) FROM memories;
