#!/bin/bash
# Startet alle Node-Unit-Tests (tools/ai-test/*-unit.mjs) und fasst das Ergebnis zusammen.
# Aufruf: bash tools/ai-test/run-unit.sh [Filter]   – Rückgabewert 1, wenn ein Test fehlschlägt.
HERE="$(cd "$(dirname "$0")" && pwd)"; cd "$HERE"
ok=0; bad=0; failed=()
for t in *-unit.mjs; do
  [[ -n "$1" && "$t" != *"$1"* ]] && continue
  out=$(timeout 180 node "$t" 2>&1); rc=$?
  if [ $rc -eq 0 ]; then ok=$((ok+1)); printf '  ok    %s\n' "$t"
  else bad=$((bad+1)); failed+=("$t"); printf '  FEHLER %s\n' "$t"; echo "$out" | grep -v '^\s*at ' | grep -v '^Node.js' | tail -4 | sed 's/^/         /'; fi
done
echo "$ok bestanden, $bad fehlgeschlagen${failed:+: ${failed[*]}}"
[ $bad -eq 0 ]
