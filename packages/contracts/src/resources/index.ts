export type Gate = {
  manual_pause: number;
  mode: "OPEN" | "PAUSED";
  gate_revision: number;
  updated_at: number;
  reason:
    "READY" | "NO_LEDGER" | "BUDGET" | "STALE" | "HEADROOM" | "UNVERIFIED";
  utc_day: string;
  admitted_dynamic_requests: number;
  limited_windows: number;
  admitted_ai_calls: number;
  held_neurons: number;
  settled_neurons: number;
  observed_at: number | null;
  valid_until: number | null;
  remaining_neurons: number | null;
};
export type Workload = {
  id: string;
  kind: string;
  state: "Running" | "Completed" | "Interrupted" | "Blocked" | "Failed";
  started: number;
  deadline: number;
  ended: number | null;
  bytes: number;
  clean: number;
};
export type StorageUsage = {
  count: number;
  bytes: number;
  held: number;
  heldCount: number;
  derived: number | null;
  generated: number | null;
  staging: number | null;
  physical: number | null;
  observed: number | null;
};
export type Usage = {
  at: number;
  storage: StorageUsage | null;
  gate: Gate | null;
  history: { day: string; neurons: number }[];
  jobs: Workload[] | null;
  sample: boolean;
  preparedBytes: number | null;
};
export const limits = {
  bytes: 250000000,
  count: 100,
  original: 10000000,
  derived: 40000000,
  generated: 30000000,
  staging: 25000000,
  physical: 400000000,
  neurons: 4000,
  requests: 500,
  calls: 80,
};
export function available(g: Gate | null) {
  return (
    !!g &&
    !g.manual_pause &&
    g.mode === "OPEN" &&
    g.reason === "READY" &&
    !!g.valid_until &&
    g.valid_until > Date.now()
  );
}
