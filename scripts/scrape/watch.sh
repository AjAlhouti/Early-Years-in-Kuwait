#!/bin/bash
# Exits (with a one-line reason) when the overnight run needs a look: a milestone, trouble
# switching address, a restart, a stall, or after the given number of minutes.
#   scripts/scrape/watch.sh [minutes]
cd "$(dirname "$0")/../.." || exit 1
LOG=data/raw/gulf.log
LIMIT=$(( ${1:-120} * 60 ))
START_LINES=$(wc -l < "$LOG")
START=$(date +%s)
while true; do
  sleep 20
  NOW=$(date +%s)
  NEW=$(tail -n +$((START_LINES + 1)) "$LOG")
  HIT=$(echo "$NEW" | grep -m1 -E "DETAILS DONE|LIKELY SCHOOLS DONE|DISCOVERY DONE|STILL FAILED|ALL COUNTRIES DONE|could not get a fresh address|\[supervisor\]|Error|error:")
  [ -n "$HIT" ] && { echo "EVENT: $HIT"; break; }
  pgrep -f "scrape/gulf.mjs" > /dev/null || { echo "EVENT: runner is not running"; break; }
  AGE=$(( NOW - $(stat -f %m "$LOG") ))
  [ "$AGE" -gt 720 ] && { echo "EVENT: no progress for $((AGE / 60)) minutes"; break; }
  [ $(( NOW - START )) -gt "$LIMIT" ] && { echo "EVENT: check-in after $(( (NOW - START) / 60 )) minutes"; break; }
done
echo "--- status"; cat data/raw/gulf-status.json 2>/dev/null | tr -d '\n' | cut -c1-600; echo
echo "--- address switches so far: $(grep -c '\[address\] now on\|back to the home line' "$LOG")"
echo "--- last lines"; tail -4 "$LOG" | cut -c1-210
