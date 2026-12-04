ALTER TABLE jobs ADD COLUMN lease_generation INTEGER NOT NULL DEFAULT 0 CHECK (lease_generation >= 0);
ALTER TABLE jobs ADD COLUMN last_error TEXT;
CREATE TABLE scheduler_dispatch (
  run_id TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE RESTRICT,
  sequence INTEGER NOT NULL CHECK (sequence >= 0)
);
CREATE TABLE scheduler_clock (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sequence INTEGER NOT NULL CHECK (sequence >= 0)
);
INSERT INTO scheduler_clock VALUES (1, 0);
CREATE TABLE execution_states (
  run_id TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE RESTRICT,
  snapshot TEXT NOT NULL CHECK (json_valid(snapshot)),
  value TEXT NOT NULL CHECK (json_valid(value) AND json_type(value) = 'object'),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  updated_at TEXT NOT NULL
);
CREATE TRIGGER execution_states_snapshot_immutable BEFORE UPDATE OF snapshot,run_id ON execution_states
WHEN NEW.snapshot IS NOT OLD.snapshot OR NEW.run_id IS NOT OLD.run_id
BEGIN SELECT RAISE(ABORT, 'Execution snapshot is immutable'); END;
CREATE TRIGGER execution_states_no_replace BEFORE INSERT ON execution_states
WHEN EXISTS (SELECT 1 FROM execution_states WHERE run_id = NEW.run_id)
BEGIN SELECT RAISE(ABORT, 'Execution snapshot cannot be replaced'); END;
CREATE TRIGGER execution_states_no_delete BEFORE DELETE ON execution_states
BEGIN SELECT RAISE(ABORT, 'Execution history cannot be deleted'); END;
CREATE TABLE execution_deliveries (
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL,
  content TEXT NOT NULL CHECK (json_valid(content)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (run_id, idempotency_key)
);
CREATE TRIGGER execution_deliveries_no_update BEFORE UPDATE ON execution_deliveries
BEGIN SELECT RAISE(ABORT, 'Logical delivery is immutable'); END;
CREATE TRIGGER execution_deliveries_no_delete BEFORE DELETE ON execution_deliveries
BEGIN SELECT RAISE(ABORT, 'Logical delivery is immutable'); END;
CREATE TRIGGER execution_deliveries_no_replace BEFORE INSERT ON execution_deliveries
WHEN EXISTS (SELECT 1 FROM execution_deliveries WHERE run_id = NEW.run_id AND idempotency_key = NEW.idempotency_key)
BEGIN SELECT RAISE(ABORT, 'Logical delivery cannot be replaced'); END;
