CREATE TABLE public_gate (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  public_epoch TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('PAUSED','OPEN')),
  manual_pause INTEGER NOT NULL CHECK (manual_pause IN (0,1)),
  gate_revision INTEGER NOT NULL CHECK (gate_revision >= 1),
  mutation_fence INTEGER NOT NULL CHECK (mutation_fence >= 0),
  mutation_ref TEXT,
  updated_at INTEGER NOT NULL,
  CHECK (manual_pause = 0 OR mode = 'PAUSED')
) STRICT;

CREATE TABLE daily_budgets (
  utc_day TEXT NOT NULL CHECK (length(utc_day) = 10),
  budget_scope TEXT NOT NULL CHECK (budget_scope IN ('PUBLIC','OWNER_PUBLIC','PUBLICATION')),
  max_neurons INTEGER NOT NULL CHECK (max_neurons BETWEEN 0 AND 10000),
  max_dynamic_requests INTEGER NOT NULL CHECK (max_dynamic_requests >= 0),
  max_ai_calls INTEGER NOT NULL CHECK (max_ai_calls >= 0),
  admitted_dynamic_requests INTEGER NOT NULL DEFAULT 0 CHECK (admitted_dynamic_requests >= 0),
  admitted_ai_calls INTEGER NOT NULL DEFAULT 0 CHECK (admitted_ai_calls >= 0),
  limited_windows INTEGER NOT NULL DEFAULT 0 CHECK(limited_windows>=0),
  held_neurons INTEGER NOT NULL DEFAULT 0 CHECK (held_neurons >= 0),
  settled_neurons INTEGER NOT NULL DEFAULT 0 CHECK (settled_neurons >= 0),
  state TEXT NOT NULL CHECK (state IN ('OPEN','PAUSED','CLOSED')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (utc_day, budget_scope)
) STRICT;

CREATE TABLE ai_reservations (
  ai_reservation_id TEXT PRIMARY KEY NOT NULL,
  utc_day TEXT NOT NULL,
  budget_scope TEXT NOT NULL,
  hold_neurons INTEGER NOT NULL CHECK (hold_neurons > 0),
  actual_neurons INTEGER CHECK (actual_neurons >= 0),
  state TEXT NOT NULL CHECK (state IN (
    'RESERVED','DISPATCHED','SETTLED','UNCERTAIN','CANCELLED'
  )),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  FOREIGN KEY (utc_day, budget_scope)
    REFERENCES daily_budgets(utc_day, budget_scope),
  CHECK (state <> 'SETTLED' OR actual_neurons IS NOT NULL)
) STRICT;

CREATE INDEX ai_reservations_reconcile ON ai_reservations(state, updated_at);

-- Only a trusted provider adapter may populate these observations.
-- The default has no verified capacity and cannot be opened from the UI.
INSERT INTO public_gate VALUES(1,lower(hex(randomblob(16))),'PAUSED',0,1,0,NULL,unixepoch()*1000);
CREATE TABLE free_capacity (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 observed_at INTEGER NOT NULL, valid_until INTEGER NOT NULL,
 verified_free INTEGER NOT NULL CHECK(verified_free IN (0,1)),
 model_ready INTEGER NOT NULL CHECK(model_ready IN (0,1)),
 remaining_neurons INTEGER NOT NULL CHECK(remaining_neurons>=0),
 CHECK(valid_until>observed_at AND valid_until-observed_at<=300000)
) STRICT;

CREATE TABLE public_leases (
 id TEXT PRIMARY KEY, client BLOB NOT NULL, created INTEGER NOT NULL,
 expires INTEGER NOT NULL, finished INTEGER
) STRICT;
CREATE INDEX leases_by_client ON public_leases(client,created);
CREATE INDEX leases_by_time ON public_leases(created);
CREATE TABLE gate_changes (
 id TEXT PRIMARY KEY, pause INTEGER NOT NULL CHECK(pause IN (0,1)),
 revision INTEGER NOT NULL, changed INTEGER NOT NULL
) STRICT;

-- A manual resume cannot override an unknown plan, stale capacity or depleted budget.
-- A provider snapshot must also cover usage incurred after its observation.
CREATE VIEW remaining_capacity AS
 SELECT c.*, c.remaining_neurons
 - coalesce((SELECT sum(held_neurons) FROM daily_budgets WHERE utc_day=date('now')),0)
 - coalesce((SELECT sum(actual_neurons) FROM ai_reservations WHERE utc_day=date('now') AND state='SETTLED' AND updated_at>=c.observed_at),0)
 AS usable
 FROM free_capacity c;

CREATE VIEW public_readiness AS
 SELECT g.*,b.limited_windows,b.utc_day,b.admitted_dynamic_requests,b.admitted_ai_calls,b.held_neurons,b.settled_neurons,
 c.observed_at,c.valid_until,c.usable AS remaining_neurons,
 CASE WHEN b.utc_day IS NULL THEN 'NO_LEDGER'
 WHEN b.state!='OPEN' OR b.admitted_dynamic_requests>=450 OR b.admitted_ai_calls>=72
 OR b.held_neurons+b.settled_neurons>=3600 THEN 'BUDGET'
 WHEN c.singleton IS NULL OR c.verified_free!=1 OR c.model_ready!=1 THEN 'UNVERIFIED'
 WHEN c.observed_at>unixepoch()*1000 OR c.valid_until<=unixepoch()*1000
 OR date(c.observed_at/1000,'unixepoch')!=date('now') THEN 'STALE'
 WHEN c.usable<6050 THEN 'HEADROOM'
 ELSE 'READY' END AS reason
 FROM public_gate g LEFT JOIN daily_budgets b ON b.utc_day=date('now') AND b.budget_scope='PUBLIC'
 LEFT JOIN remaining_capacity c ON c.singleton=1;

CREATE TRIGGER apply_gate_change AFTER INSERT ON gate_changes BEGIN
 UPDATE public_gate SET manual_pause=NEW.pause, mode=CASE NEW.pause WHEN 1 THEN 'PAUSED' ELSE 'OPEN' END,
 gate_revision=gate_revision+1,updated_at=NEW.changed
 WHERE singleton_id=1 AND gate_revision=NEW.revision
 AND (NEW.pause=1 OR EXISTS(SELECT 1 FROM public_readiness WHERE reason='READY'));
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'gate unavailable') END;
END;

CREATE TRIGGER count_dynamic AFTER INSERT ON public_leases BEGIN
 UPDATE daily_budgets SET admitted_dynamic_requests=admitted_dynamic_requests+1, updated_at=NEW.created
 WHERE utc_day=date('now') AND budget_scope='PUBLIC' AND admitted_dynamic_requests<max_dynamic_requests;
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'no public capacity') END;
END;

-- Hold the verified maximum before dispatch. Unknown outcomes retain their hold.
CREATE TRIGGER reserve_ai BEFORE INSERT ON ai_reservations BEGIN
 SELECT CASE WHEN NEW.state!='RESERVED' OR NEW.utc_day!=date('now')
 OR NOT EXISTS(SELECT 1 FROM public_readiness WHERE (NEW.budget_scope='PUBLIC' AND reason='READY' AND mode='OPEN' AND manual_pause=0) OR (NEW.budget_scope!='PUBLIC' AND EXISTS(
   SELECT 1 FROM remaining_capacity WHERE verified_free=1 AND model_ready=1
   AND observed_at<=unixepoch()*1000 AND valid_until>unixepoch()*1000
   AND date(observed_at/1000,'unixepoch')=date('now') AND usable>=3050)))
 THEN RAISE(ABORT,'unavailable') END;
 UPDATE daily_budgets SET admitted_ai_calls=admitted_ai_calls+1,held_neurons=held_neurons+NEW.hold_neurons,updated_at=NEW.created_at
 WHERE utc_day=NEW.utc_day AND budget_scope=NEW.budget_scope AND state='OPEN'
 AND admitted_ai_calls<max_ai_calls AND settled_neurons+held_neurons+NEW.hold_neurons<=max_neurons
 AND NEW.hold_neurons<=50
 AND (SELECT count(*) FROM ai_reservations WHERE utc_day=NEW.utc_day AND budget_scope=NEW.budget_scope AND state IN ('RESERVED','DISPATCHED','UNCERTAIN'))<2;
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'budget unavailable') END;
END;
CREATE TRIGGER settle_ai AFTER UPDATE OF state ON ai_reservations
 WHEN OLD.state IN ('RESERVED','DISPATCHED','UNCERTAIN') AND NEW.state IN ('SETTLED','CANCELLED') BEGIN
 UPDATE daily_budgets SET held_neurons=held_neurons-OLD.hold_neurons,
 settled_neurons=settled_neurons+coalesce(NEW.actual_neurons,0),updated_at=NEW.updated_at
 WHERE utc_day=OLD.utc_day AND budget_scope=OLD.budget_scope;
END;


