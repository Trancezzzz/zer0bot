ALTER TABLE `knowledge_sources` ADD `synced` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TRIGGER sync_knowledge_insert AFTER INSERT ON knowledge_sources WHEN NEW.synced = 0 AND (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('knowledge', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_knowledge_update AFTER UPDATE ON knowledge_sources WHEN NEW.synced = 0 AND (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('knowledge', NEW.id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER sync_knowledge_delete AFTER DELETE ON knowledge_sources WHEN OLD.synced = 0 AND (SELECT applying FROM sync_flags WHERE id = 0) IS NOT 1 BEGIN INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) VALUES ('knowledge', OLD.id, 1, CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
INSERT INTO sync_changes (kind, entity_id, deleted, changed_at) SELECT 'knowledge', id, 0, CAST(unixepoch('subsec') * 1000 AS INTEGER) FROM knowledge_sources;
