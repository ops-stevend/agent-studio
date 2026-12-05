CREATE TABLE message_inbox (
  message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE RESTRICT,
  run_id TEXT NOT NULL,
  recipient_session_id TEXT NOT NULL,
  sequence INTEGER NOT NULL CHECK(sequence > 0),
  task_id TEXT,
  assigned_turn_id TEXT,
  UNIQUE(recipient_session_id,sequence),
  FOREIGN KEY(recipient_session_id,run_id) REFERENCES sessions(id,run_id) ON DELETE RESTRICT,
  FOREIGN KEY(task_id,run_id) REFERENCES tasks(id,run_id) ON DELETE RESTRICT,
  FOREIGN KEY(assigned_turn_id,run_id) REFERENCES turns(id,run_id) ON DELETE RESTRICT
);
CREATE INDEX message_inbox_run_recipient_sequence ON message_inbox(run_id,recipient_session_id,sequence);
CREATE INDEX message_inbox_turn ON message_inbox(assigned_turn_id);
INSERT INTO message_inbox(message_id,run_id,recipient_session_id,sequence)
SELECT id,run_id,recipient_session_id,row_number() OVER (PARTITION BY recipient_session_id ORDER BY created_at,id) FROM messages;
CREATE TABLE rejected_messages (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE RESTRICT,
  sender_session_id TEXT NOT NULL,
  recipient_node_id TEXT,
  reason TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  value TEXT NOT NULL CHECK(json_valid(value) AND json_type(value)='object'),
  FOREIGN KEY(sender_session_id,run_id) REFERENCES sessions(id,run_id) ON DELETE RESTRICT
);
CREATE INDEX rejected_messages_run_time ON rejected_messages(run_id,occurred_at,id);
CREATE TRIGGER rejected_messages_no_update BEFORE UPDATE ON rejected_messages
BEGIN SELECT RAISE(ABORT,'Rejection audit is immutable'); END;
CREATE TRIGGER rejected_messages_no_delete BEFORE DELETE ON rejected_messages
BEGIN SELECT RAISE(ABORT,'Rejection audit is immutable'); END;
CREATE TRIGGER rejected_messages_no_replace BEFORE INSERT ON rejected_messages
WHEN EXISTS(SELECT 1 FROM rejected_messages WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'Rejection audit cannot be replaced'); END;

CREATE TRIGGER message_inbox_validate_insert BEFORE INSERT ON message_inbox
WHEN NOT EXISTS(SELECT 1 FROM messages m WHERE m.id=NEW.message_id AND m.run_id=NEW.run_id AND m.recipient_session_id=NEW.recipient_session_id)
 OR (NEW.assigned_turn_id IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM turns t JOIN messages m ON m.id=NEW.message_id
   WHERE t.id=NEW.assigned_turn_id AND t.run_id=NEW.run_id AND t.session_id=NEW.recipient_session_id
     AND (NEW.task_id IS NULL OR NEW.task_id=t.task_id)
     AND json_extract(t.value,'$.correlationId')=json_extract(m.value,'$.correlationId')
 ))
BEGIN SELECT RAISE(ABORT,'Inbox association does not match its message and turn'); END;
CREATE TRIGGER message_inbox_validate_update BEFORE UPDATE ON message_inbox
WHEN NEW.message_id IS NOT OLD.message_id OR NEW.run_id IS NOT OLD.run_id
 OR NEW.recipient_session_id IS NOT OLD.recipient_session_id OR NEW.sequence IS NOT OLD.sequence
 OR NEW.task_id IS NOT OLD.task_id
 OR (NEW.assigned_turn_id IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM turns t JOIN messages m ON m.id=NEW.message_id
   WHERE t.id=NEW.assigned_turn_id AND t.run_id=NEW.run_id AND t.session_id=NEW.recipient_session_id
     AND (NEW.task_id IS NULL OR NEW.task_id=t.task_id)
     AND json_extract(t.value,'$.correlationId')=json_extract(m.value,'$.correlationId')
 ))
BEGIN SELECT RAISE(ABORT,'Inbox association is immutable or does not match its turn'); END;
CREATE TRIGGER message_inbox_no_delete BEFORE DELETE ON message_inbox
BEGIN SELECT RAISE(ABORT,'Inbox acceptance history cannot be deleted'); END;
CREATE TRIGGER message_inbox_no_replace BEFORE INSERT ON message_inbox
WHEN EXISTS(SELECT 1 FROM message_inbox WHERE message_id=NEW.message_id)
BEGIN SELECT RAISE(ABORT,'Inbox acceptance history cannot be replaced'); END;
