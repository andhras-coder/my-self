CREATE TABLE capacity_ledgers (
  generation_id TEXT PRIMARY KEY NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('A','B')),
  state TEXT NOT NULL CHECK (state IN ('OPEN','FROZEN','RECONCILE','RETIRED')),
  originals_count INTEGER NOT NULL DEFAULT 0 CHECK (originals_count >= 0),
  original_bytes INTEGER NOT NULL DEFAULT 0 CHECK (original_bytes >= 0),
  reserved_original_count INTEGER NOT NULL DEFAULT 0 CHECK (reserved_original_count >= 0),
  reserved_original_delta INTEGER NOT NULL DEFAULT 0 CHECK (reserved_original_delta >= 0),
  derived_bytes INTEGER NOT NULL DEFAULT 0 CHECK (derived_bytes >= 0),
  reserved_derived_bytes INTEGER NOT NULL DEFAULT 0 CHECK (reserved_derived_bytes >= 0),
  generated_bytes INTEGER NOT NULL DEFAULT 0 CHECK (generated_bytes >= 0),
  reserved_generated_bytes INTEGER NOT NULL DEFAULT 0 CHECK (reserved_generated_bytes >= 0),
  staging_reserved_bytes INTEGER NOT NULL DEFAULT 0 CHECK (staging_reserved_bytes >= 0),
  physical_observed_bytes INTEGER NOT NULL DEFAULT 0 CHECK (physical_observed_bytes >= 0),
  physical_observed_at INTEGER,
  updated_at INTEGER NOT NULL,
  CHECK (originals_count + reserved_original_count <= 100),
  CHECK (original_bytes + reserved_original_delta <= 250000000),
  CHECK (derived_bytes + reserved_derived_bytes <= 40000000),
  CHECK (generated_bytes + reserved_generated_bytes <= 30000000),
  CHECK (staging_reserved_bytes <= 25000000)
) STRICT;

CREATE TABLE owner_usage_daily (
  utc_day TEXT NOT NULL CHECK (length(utc_day) = 10),
  metric TEXT NOT NULL CHECK (metric IN (
    'OWNER_REQUESTS','UPLOAD_BYTES','DOWNLOAD_BYTES',
    'PROCESS_JOBS','D1_ROWS_READ_ESTIMATE','D1_ROWS_WRITTEN_ESTIMATE'
  )),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (utc_day, metric)
) STRICT;

-- No content, filenames or prompts. Jobs are admitted before the work begins.
CREATE TABLE workload_runs (
 id TEXT PRIMARY KEY,
 kind TEXT NOT NULL CHECK(kind IN ('Original download','Document processing','OCR','Embedding','Indexing','Document generation')),
 state TEXT NOT NULL CHECK(state IN ('Running','Completed','Interrupted','Blocked','Failed')),
 started INTEGER NOT NULL,deadline INTEGER NOT NULL,ended INTEGER,
 bytes INTEGER NOT NULL CHECK(bytes>=0), clean INTEGER NOT NULL DEFAULT 0 CHECK(clean IN (0,1))
) STRICT;
CREATE INDEX workload_time ON workload_runs(started);
CREATE INDEX running_deadline ON workload_runs(state,deadline);

CREATE TRIGGER record_prepared_bytes AFTER UPDATE OF state ON workload_runs
WHEN OLD.state='Running' AND NEW.state='Completed' AND NEW.kind='Original download'
BEGIN
  INSERT INTO owner_usage_daily VALUES(date('now'),'DOWNLOAD_BYTES',NEW.bytes,NEW.ended)
  ON CONFLICT(utc_day,metric) DO UPDATE SET amount=amount+excluded.amount,updated_at=excluded.updated_at;
END;
