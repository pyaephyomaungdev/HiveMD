#!/usr/bin/env bash
set -euo pipefail

MAX_ITERATIONS="${HIVEMD_MAX_ITERATIONS:-10}"
SLEEP_SECONDS="${HIVEMD_LOOP_SLEEP:-5}"
VAULT_PATH="${HIVEMD_VAULT_PATH:-$(pwd)}"
export HIVEMD_VAULT_PATH="${VAULT_PATH}"

if ! command -v claude >/dev/null 2>&1; then
  echo "Error: claude CLI not found in PATH." >&2
  exit 1
fi

echo "[hivemd-loop] Starting batch worker (vault=${VAULT_PATH}, max_iterations=${MAX_ITERATIONS})"

for ((i = 1; i <= MAX_ITERATIONS; i++)); do
  echo "[hivemd-loop] Iteration ${i}/${MAX_ITERATIONS}"
  OUTPUT="$(claude -p "/next-hivemd — Follow the HiveMD /next-hivemd rule strictly. If claim_next_task returns claimed:false, reply exactly HIVEMD_NO_TASKS." --output-format text)"
  echo "$OUTPUT"

  if echo "$OUTPUT" | grep -q "HIVEMD_NO_TASKS"; then
    echo "[hivemd-loop] No ready tasks remaining. Exiting cleanly."
    exit 0
  fi

  sleep "$SLEEP_SECONDS"
done

echo "[hivemd-loop] Reached max iterations (${MAX_ITERATIONS})."
