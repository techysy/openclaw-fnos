#!/bin/bash
#
# Pre-seed OpenClaw's config with 10Router (OpenAI-compatible gateway on this
# NAS) as the default model provider.
#
# Usage:
#   preconfigure-10router.sh <openclaw.json path> [--force]
#
# The script merges into an existing config rather than overwriting it: an
# operator who already configured providers must not lose them.
#
# Called with --force it replaces models.providers["10router"] and sets the
# default model, leaving every other provider untouched.

set -euo pipefail

CONFIG_PATH="${1:-}"
FORCE="${2:-}"

ROUTER_BASE_URL="${TENROUTER_BASE_URL:-http://192.168.31.101:20127/v1}"
ROUTER_API_KEY="${TENROUTER_API_KEY:?请先设置环境变量 TENROUTER_API_KEY}"
ROUTER_MODEL="${TENROUTER_MODEL:-CodeBuddy}"
PROVIDER_ID="10router"

[ -n "${CONFIG_PATH}" ] || { echo "usage: $0 <openclaw.json path> [--force]" >&2; exit 1; }

NODE_BIN="${NODE_BIN:-/var/apps/nodejs_v24/target/bin/node}"
[ -x "${NODE_BIN}" ] || NODE_BIN="$(command -v node)"
[ -n "${NODE_BIN}" ] || { echo "node not found" >&2; exit 1; }

CONFIG_PATH="${CONFIG_PATH}" \
ROUTER_BASE_URL="${ROUTER_BASE_URL}" \
ROUTER_API_KEY="${ROUTER_API_KEY}" \
ROUTER_MODEL="${ROUTER_MODEL}" \
PROVIDER_ID="${PROVIDER_ID}" \
FORCE="${FORCE}" \
"${NODE_BIN}" - <<'JSEOF'
const fs = require('fs');
const path = require('path');

const cfgPath = process.env.CONFIG_PATH;
const baseUrl = process.env.ROUTER_BASE_URL;
const apiKey = process.env.ROUTER_API_KEY;
const model = process.env.ROUTER_MODEL;
const providerId = process.env.PROVIDER_ID;
const force = process.env.FORCE === '--force';

let cfg = {};
if (fs.existsSync(cfgPath)) {
  try {
    cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  } catch (e) {
    console.error(`existing config is not valid JSON, refusing to touch it: ${e.message}`);
    process.exit(1);
  }
}

cfg.models = cfg.models && typeof cfg.models === 'object' ? cfg.models : {};
cfg.models.providers = cfg.models.providers && typeof cfg.models.providers === 'object'
  ? cfg.models.providers : {};

if (cfg.models.providers[providerId] && !force) {
  console.log(`[10router] provider already configured; leaving it as-is (use --force to replace)`);
} else {
  // api: "openai-completions" tells OpenClaw to speak the OpenAI chat
  // completions protocol, which is what 10Router exposes.
  cfg.models.providers[providerId] = {
    baseUrl,
    api: 'openai-completions',
    apiKey,
    models: {
      [model]: {
        id: model,
        name: `${model} (10Router)`,
      },
    },
  };
  console.log(`[10router] wrote provider ${providerId} -> ${baseUrl} model=${model}`);
}

// Select it as the agent default without disturbing unrelated agent settings.
cfg.agents = cfg.agents && typeof cfg.agents === 'object' ? cfg.agents : {};
cfg.agents.defaults = cfg.agents.defaults && typeof cfg.agents.defaults === 'object'
  ? cfg.agents.defaults : {};
const ref = `${providerId}/${model}`;
const before = cfg.agents.defaults.model;
if (before !== ref || force) {
  cfg.agents.defaults.model = ref;
  console.log(`[10router] agents.defaults.model: ${before === undefined ? '(unset)' : before} -> ${ref}`);
}

fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
console.log(`[10router] config written: ${cfgPath}`);
JSEOF
