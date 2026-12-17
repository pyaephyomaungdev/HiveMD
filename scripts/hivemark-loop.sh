#!/usr/bin/env bash
set -euo pipefail

MAX_ITERATIONS="${HIVEMARK_MAX_ITERATIONS:-10}"
SLEEP_SECONDS="${HIVEMARK_LOOP_SLEEP:-5}"
VAULT_PATH="${HIVEMARK_VAULT_PATH:-$(pwd)}"
export HIVEMARK_VAULT_PATH="${VAULT_PATH}"

if ! command -v claude >/dev/null 2>&1; then
  echo "Error: claude CLI not found in PATH." >&2
  exit 1
fi

echo "[hivemark-loop] Starting batch worker (vault=${VAULT_PATH}, max_iterations=${MAX_ITERATIONS})"

for ((i = 1; i <= MAX_ITERATIONS; i++)); do
  echo "[hivemark-loop] Iteration ${i}/${MAX_ITERATIONS}"
  OUTPUT="$(claude -p "/next-hivemd — Follow the HiveMD /next-hivemd rule strictly. If claim_next_task returns claimed:false, reply exactly HIVEMARK_NO_TASKS." --output-format text)"
  echo "$OUTPUT"

  if echo "$OUTPUT" | grep -q "HIVEMARK_NO_TASKS"; then
    echo "[hivemark-loop] No ready tasks remaining. Exiting cleanly."
    exit 0
  fi

  sleep "$SLEEP_SECONDS"
done

echo "[hivemark-loop] Reached max iterations (${MAX_ITERATIONS})."
