// Keep synthetic knowledge until the knowledge module is ready.
export function sampleResources(db) {
  const generation = crypto.randomUUID();
  const examples = [
    [
      "Career highlights",
      "KNOWLEDGE",
      "Alex builds accessible web applications and mentors new developers.",
      false,
    ],
    [
      "Project details",
      "KNOWLEDGE",
      "The calendar prototype supports keyboard navigation and offline drafts.",
      false,
    ],
  ];
  const now = Date.now();
  const items = examples.map(([name, kind, text, locked]) => {
    const id = crypto.randomUUID(),
      version = crypto.randomUUID(),
      bytes = new TextEncoder().encode(text);
    db.prepare(
      `INSERT INTO resource_policies(generation_id,resource_id,resource_kind,current_version_id,policy_revision,classification,lifecycle,identity_locked,original_bytes,created_at,updated_at)
 VALUES(?,?,?,?,1,?,'ACTIVE',?,?,?,?)`,
    ).run(
      generation,
      id,
      kind,
      version,
      locked ? "PRIVATE" : "RESTRICTED",
      Number(locked),
      kind === "DOCUMENT" ? bytes.length : 0,
      now,
      now,
    );
    return { name, id, version, kind, revision: 1, bytes, locked };
  });
  return { generation, items };
}
