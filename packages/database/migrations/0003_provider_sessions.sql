-- Provider references are opaque. Ownership is retained after expiry/disposal.
CREATE TABLE provider_sessions (
  runtime_id TEXT NOT NULL,
  external_id TEXT NOT NULL CHECK(length(external_id) BETWEEN 1 AND 2048),
  run_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  adapter_version TEXT,
  status TEXT NOT NULL CHECK(status IN ('active','expired','unavailable','closed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(runtime_id,external_id),
  FOREIGN KEY(session_id,run_id) REFERENCES sessions(id,run_id) ON DELETE RESTRICT
);
CREATE INDEX provider_sessions_owner ON provider_sessions(session_id,created_at);
-- Legacy references remain visible but cannot be resumed without a known version.
INSERT INTO provider_sessions(runtime_id,external_id,run_id,session_id,adapter_version,status,created_at,updated_at)
SELECT json_extract(value,'$.runtimeId'),json_extract(value,'$.providerSession.externalId'),run_id,id,
 json_extract(value,'$.providerSession.adapterVersion'),json_extract(value,'$.providerSession.status'),created_at,updated_at
FROM sessions WHERE json_type(value,'$.providerSession')='object';
CREATE TRIGGER provider_sessions_insert_guard BEFORE INSERT ON provider_sessions BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM sessions s WHERE s.id=NEW.session_id AND s.run_id=NEW.run_id AND json_extract(s.value,'$.runtimeId')=NEW.runtime_id)
 THEN RAISE(ABORT,'Provider session must match managed session runtime and run') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM sessions s WHERE s.id=NEW.session_id AND json_extract(s.value,'$.adapterVersion') IS NEW.adapter_version)
 THEN RAISE(ABORT,'Provider session adapter version must match managed pin') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM provider_sessions p WHERE p.session_id=NEW.session_id AND (p.adapter_version IS NOT NEW.adapter_version OR p.runtime_id<>NEW.runtime_id))
 THEN RAISE(ABORT,'Provider session adapter version is immutable') END;
END;
CREATE TRIGGER provider_sessions_update_guard BEFORE UPDATE ON provider_sessions BEGIN
 SELECT CASE WHEN OLD.runtime_id<>NEW.runtime_id OR OLD.external_id<>NEW.external_id OR OLD.run_id<>NEW.run_id OR OLD.session_id<>NEW.session_id OR OLD.adapter_version IS NOT NEW.adapter_version OR OLD.created_at<>NEW.created_at
 THEN RAISE(ABORT,'Provider session ownership is immutable') END;
 SELECT CASE WHEN OLD.status IN ('expired','closed') AND NEW.status<>OLD.status
 THEN RAISE(ABORT,'Terminal provider session status is immutable') END;
END;
CREATE TRIGGER provider_sessions_no_delete BEFORE DELETE ON provider_sessions BEGIN
 SELECT RAISE(ABORT,'Provider session ownership history is immutable');
END;
CREATE TRIGGER sessions_provider_insert_guard BEFORE INSERT ON sessions WHEN json_type(NEW.value,'$.providerSession')='object' BEGIN
 SELECT RAISE(ABORT,'Provider sessions require a managed owner before binding');
END;
CREATE TRIGGER sessions_provider_update_guard BEFORE UPDATE OF value ON sessions BEGIN
 SELECT CASE WHEN json_extract(OLD.value,'$.adapterVersion') IS NOT NULL AND json_extract(NEW.value,'$.adapterVersion') IS NOT json_extract(OLD.value,'$.adapterVersion')
 THEN RAISE(ABORT,'Managed adapter version is immutable') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM provider_sessions p WHERE p.session_id=OLD.id) AND
 (json_extract(NEW.value,'$.runtimeId') IS NOT json_extract(OLD.value,'$.runtimeId') OR NEW.run_id<>OLD.run_id OR NEW.id<>OLD.id)
 THEN RAISE(ABORT,'Bound provider session owner is immutable') END;
 SELECT CASE WHEN json_type(NEW.value,'$.providerSession')='object' AND NOT EXISTS(
 SELECT 1 FROM provider_sessions p WHERE p.session_id=NEW.id AND p.run_id=NEW.run_id
 AND p.runtime_id=json_extract(NEW.value,'$.runtimeId') AND p.external_id=json_extract(NEW.value,'$.providerSession.externalId')
 AND p.adapter_version IS json_extract(NEW.value,'$.providerSession.adapterVersion') AND p.status=json_extract(NEW.value,'$.providerSession.status'))
 THEN RAISE(ABORT,'Provider reference must match registered ownership and status') END;
 SELECT CASE WHEN json_type(OLD.value,'$.providerSession')='object' AND json_type(NEW.value,'$.providerSession') IS NOT 'object'
 THEN RAISE(ABORT,'Provider session history cannot be cleared') END;
END;
