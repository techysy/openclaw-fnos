#!/bin/bash
#
# Apply the OpenClaw agent-database self-healing patch to the official
# fnOS trim.openclaw server bundle.
#
# Why: trim.openclaw 0.1.5 installs openclaw@latest on "check for updates".
# Newer OpenClaw runtimes refuse to start when an agent database's
# PRAGMA user_version is below their floor (2026.10.8 requires >= 25), so the
# Gateway exits before listening and the panel reports "cannot start".
# Upstream expects a manual `openclaw doctor --fix`; this patch runs it
# automatically, before the Gateway spawns, with a pre-migration snapshot.
#
# The patch is idempotent: re-running it on an already patched bundle is a
# no-op, so it survives our own rebuilds.

set -euo pipefail

SERVER_JS="${1:-/vol4/@appcenter/trim.openclaw/server/index.js}"
MARKER="/* openclaw-fnos:schema-self-heal */"

[ -f "${SERVER_JS}" ] || { echo "not found: ${SERVER_JS}" >&2; exit 1; }

if grep -qF "${MARKER}" "${SERVER_JS}"; then
    echo "already patched: ${SERVER_JS}"
    exit 0
fi

STAMP="$(date '+%Y%m%d-%H%M%S')"
cp -a "${SERVER_JS}" "${SERVER_JS}.bak-schema-heal-${STAMP}"
echo "backup: ${SERVER_JS}.bak-schema-heal-${STAMP}"

python3 - "${SERVER_JS}" "${MARKER}" <<'PYEOF'
import sys

path, marker = sys.argv[1], sys.argv[2]
src = open(path, 'r', encoding='utf-8').read()

HELPER = marker + r'''
// Runs `openclaw doctor --fix` for every agent database whose schema is below
// the runtime floor, after snapshotting it. The Gateway aborts on an outdated
// schema, so this must finish before spawnDetachedToLog launches it.
async function selfHealAgentSchema(instance, enqueue) {
  const MIN_SCHEMA = 25;
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { DatabaseSync } = await import("node:sqlite");

  const stateRoot = instance.configPath ? path.dirname(instance.configPath) : null;
  if (!stateRoot) return;
  const agentsDir = path.join(stateRoot, "agents");
  if (!fs.existsSync(agentsDir)) return;

  const dbs = [];
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "openclaw-agent.sqlite") dbs.push(full);
    }
  };
  walk(agentsDir);
  if (dbs.length === 0) return;

  const readVersion = (dbPath) => {
    try {
      const db = new DatabaseSync(dbPath, { readOnly: true });
      const row = db.prepare("PRAGMA user_version").get();
      db.close();
      return Number(row.user_version);
    } catch (e) {
      emitLog(enqueue, "stderr", `[schema-heal] cannot read schema of ${dbPath}: ${e.message}`);
      return null;
    }
  };

  const stale = dbs.filter((dbPath) => {
    const version = readVersion(dbPath);
    return version !== null && version < MIN_SCHEMA;
  });
  if (stale.length === 0) return;

  for (const dbPath of stale) {
    emitLog(enqueue, "info", `[schema-heal] ${dbPath} is at schema v${readVersion(dbPath)} (runtime needs >= v${MIN_SCHEMA})`);
  }

  // Snapshot db + WAL + SHM: restoring only the .sqlite file while a WAL
  // exists would corrupt the database.
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  for (const dbPath of stale) {
    const backupDir = path.join(instance.dataRoot, "backups", `schema-${stamp}`);
    fs.mkdirSync(backupDir, { recursive: true });
    const label = path.basename(path.dirname(path.dirname(dbPath)));
    for (const suffix of ["", "-wal", "-shm"]) {
      if (fs.existsSync(dbPath + suffix)) {
        fs.copyFileSync(dbPath + suffix, path.join(backupDir, `${label}${suffix}`));
      }
    }
    emitLog(enqueue, "info", `[schema-heal] snapshot: ${backupDir}`);
  }

  emitLog(enqueue, "info", "[schema-heal] running `openclaw doctor --fix --non-interactive` ...");
  const migration = Bun.spawn(
    [await requireOpenclawBinary(instance), "doctor", "--fix", "--non-interactive"],
    {
      cwd: openclawSpawnCwd(instance),
      env: openclawEnv(instance),
      stdout: "pipe",
      stderr: "pipe"
    }
  );
  const exitCode = await migration.exited;
  const output = `${await new Response(migration.stdout).text()}${await new Response(migration.stderr).text()}`.trim();
  if (output) {
    for (const line of output.split("\n").slice(-25)) {
      emitLog(enqueue, "info", `[schema-heal] ${line}`);
    }
  }

  // doctor exits nonzero on unrelated findings (missing API keys, channels),
  // so the schema itself is the verdict, not the exit code.
  const stillStale = stale.filter((dbPath) => {
    const version = readVersion(dbPath);
    return version === null || version < MIN_SCHEMA;
  });
  if (stillStale.length > 0) {
    emitLog(enqueue, "error", `[schema-heal] migration failed (doctor exit=${exitCode}); ${stillStale.length} database(s) still below v${MIN_SCHEMA}. Snapshot kept in ${instance.dataRoot}/backups`);
    updateInstance(instance.id, { status: "error" });
    throw new Error(`OpenClaw agent database schema is below v${MIN_SCHEMA} and could not be migrated automatically. See the schema-heal log lines above.`);
  }
  emitLog(enqueue, "success", `[schema-heal] agent database schema migrated to v${MIN_SCHEMA}+ (doctor exit=${exitCode})`);
}
'''

anchor = 'async function startOpenclaw(instance, port, enqueue, c3) {'
if anchor not in src:
    print('ERROR: startOpenclaw anchor not found', file=sys.stderr)
    sys.exit(1)
src = src.replace(anchor, HELPER + '\n' + anchor, 1)

# Call it right after the preflight gate, before the binary is resolved.
call_anchor = '  emitLog(enqueue, "success", "OpenClaw environment preflight passed.")' + ';'
if call_anchor not in src:
    print('ERROR: preflight-passed anchor not found', file=sys.stderr)
    sys.exit(1)
src = src.replace(
    call_anchor,
    call_anchor + '\n  await selfHealAgentSchema(instance, enqueue)' + ';',
    1,
)

open(path, 'w', encoding='utf-8').write(src)
print('patched ok')
PYEOF

node --check "${SERVER_JS}" 2>/dev/null || true

# ---------------------------------------------------------------------------
# Second half: make 10Router the default model provider.
# The panel stores the managed instance config under the app home; seeding it
# here means the panel boots with a working model instead of an empty catalog.
# ---------------------------------------------------------------------------
OFFICIAL_CONFIG="${OFFICIAL_CONFIG:-/vol4/@apphome/trim.openclaw/data/home/.openclaw/openclaw.json}"
PRECONFIG="$(cd "$(dirname "$0")" && pwd)/preconfigure-10router.sh"

if [ -x "${PRECONFIG}" ]; then
    if [ -f "${OFFICIAL_CONFIG}" ] || [ "${SEED_10ROUTER_ALWAYS:-0}" = "1" ]; then
        echo "seeding 10Router provider into ${OFFICIAL_CONFIG}"
        "${PRECONFIG}" "${OFFICIAL_CONFIG}" || echo "WARNING: 10Router preconfiguration failed; panel will start without a default model" >&2
    else
        echo "note: ${OFFICIAL_CONFIG} does not exist yet; 10Router will be seeded by the post-install step"
    fi
fi

echo "done: ${SERVER_JS}"
