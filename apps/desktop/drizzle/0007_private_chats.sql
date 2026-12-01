ALTER TABLE `conversations` ADD `private` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Private chats never enter the sync change log.
DROP TRIGGER sync_conversations_insert;--> statement-breakpoint
CREATE TRIGGER sync_conversations_insert AFTER INSERT ON conversations WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 AND NEW.private = 0 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('conversation', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;--> statement-breakpoint
DROP TRIGGER sync_conversations_update;--> statement-breakpoint
CREATE TRIGGER sync_conversations_update AFTER UPDATE ON conversations WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 AND NEW.private = 0 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('conversation', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;--> statement-breakpoint
DROP TRIGGER sync_conversations_delete;--> statement-breakpoint
CREATE TRIGGER sync_conversations_delete AFTER DELETE ON conversations WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 AND OLD.private = 0 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('conversation', OLD.id, 1, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;--> statement-breakpoint
DROP TRIGGER sync_messages_insert;--> statement-breakpoint
CREATE TRIGGER sync_messages_insert AFTER INSERT ON messages WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 AND (SELECT private FROM conversations WHERE id = NEW.conversation_id) = 0 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('conversation', NEW.conversation_id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;--> statement-breakpoint
DROP TRIGGER sync_messages_update;--> statement-breakpoint
CREATE TRIGGER sync_messages_update AFTER UPDATE ON messages WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 AND (SELECT private FROM conversations WHERE id = NEW.conversation_id) = 0 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('conversation', NEW.conversation_id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;--> statement-breakpoint
DROP TRIGGER sync_messages_delete;--> statement-breakpoint
CREATE TRIGGER sync_messages_delete AFTER DELETE ON messages WHEN (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 AND (SELECT private FROM conversations WHERE id = OLD.conversation_id) = 0 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('conversation', OLD.conversation_id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
