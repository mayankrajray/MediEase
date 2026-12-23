#!/usr/bin/env bash
# The nightly demo job (issue #92; RUNBOOK 37b). Run on the VM at 00:05 India time by the
# mediease-demo-daily timer (infra/gcp/), or by hand: make demo-daily [DRY_RUN=1].
#
# For each clinic slug in $DEMO_LIST (one per line; blank lines and # comments ignored) it runs
# the API image's demo_refresh in daily mode: 4 to 8 of the demo's visits on each day since the
# clinic's last one, today's bookings and the week ahead. demo_refresh refuses any slug that is
# not a bundled demo clinic, and any clinic with staff the demo files do not name, so a real
# clinic listed by mistake is skipped and nothing is written to it.
#
# Once, DEMO_NEW_AFTER_DAYS (30) days after the first run, it creates the bundled invented clinic
# $DEMO_NEW_SLUG, saves its logins to $DEMO_LOGINS_DIR/<slug>.txt (owner-only) and adds the slug
# to the list. The journal gets counts only; any failure emails OPS_ALERT_EMAIL.
set -uo pipefail
umask 077
cd "$(dirname "$0")/.." || exit 1

COMPOSE="${COMPOSE:-docker compose}"
DEMO_LIST="${DEMO_LIST:-/opt/mediease/demo-clinics.txt}"
STATE_DIR="${DEMO_STATE_DIR:-${STATE_DIRECTORY:-/var/lib/mediease-demo-daily}}"
DEMO_LOGINS_DIR="${DEMO_LOGINS_DIR:-/opt/mediease/.demo-logins}"
DEMO_NEW_SLUG="${DEMO_NEW_SLUG:-aravali-family-health-clinic}"
DEMO_NEW_AFTER_DAYS="${DEMO_NEW_AFTER_DAYS:-30}"
DRY_RUN="${DEMO_DRY_RUN:-}"
NOW="${DEMO_NOW:-$(date +%s)}"
RUN="${DEMO_RUN:-}"  # tests: a command used instead of the container

refresh() {  # refresh <slug>
  local slug=$1
  if [ -n "$RUN" ]; then
    $RUN "$slug" --daily
  else
    $COMPOSE run --rm --no-deps -T api python -m mediease_api.delivery.cli.demo_refresh \
      --slug "$slug" --confirm "$slug" --daily ${DRY_RUN:+--dry-run}
  fi
}

failures=()
[ -f "$DEMO_LIST" ] || { echo "demo-daily: no list at $DEMO_LIST; nothing to do"; exit 0; }
mapfile -t slugs < <(sed -e 's/#.*//' -e 's/[[:space:]]//g' "$DEMO_LIST" | grep -E '^[a-z0-9-]+$' | sort -u)
echo "demo-daily: ${#slugs[@]} clinic(s) listed"
for slug in "${slugs[@]}"; do
  if out=$(refresh "$slug" 2>&1); then
    printf '%s\n' "$out" | grep -E '^demo-refresh:' | sed "s/^/[$slug] /"
  else
    printf '%s\n' "$out" | grep -E '^demo-refresh:' | sed "s/^/[$slug] /"
    failures+=("$slug")
  fi
done

# The one new clinic, DEMO_NEW_AFTER_DAYS after the first run.
mkdir -p "$STATE_DIR"
[ -f "$STATE_DIR/started" ] || [ -n "$DRY_RUN" ] || echo "$NOW" >"$STATE_DIR/started"
started=$(cat "$STATE_DIR/started" 2>/dev/null || echo "$NOW")
days=$(( (NOW - started) / 86400 ))
if [ ! -f "$STATE_DIR/created" ] && [ "$days" -ge "$DEMO_NEW_AFTER_DAYS" ]; then
  if [ -n "$DRY_RUN" ]; then
    echo "demo-daily: would create $DEMO_NEW_SLUG (day $days)"
  else
    mkdir -p "$DEMO_LOGINS_DIR" && chmod 700 "$DEMO_LOGINS_DIR"
    if [ -z "$RUN" ]; then
      out=$($COMPOSE run --rm --no-deps -T -v "$DEMO_LOGINS_DIR:/logins" api \
        python -m mediease_api.delivery.cli.demo_refresh --slug "$DEMO_NEW_SLUG" \
        --confirm "$DEMO_NEW_SLUG" --create --logins-file "/logins/$DEMO_NEW_SLUG.txt" 2>&1)
      rc=$?
    else
      out=$($RUN "$DEMO_NEW_SLUG" --create 2>&1)
      rc=$?
    fi
    printf '%s\n' "$out" | grep -E '^demo-refresh:' | sed "s/^/[$DEMO_NEW_SLUG] /"
    if [ "$rc" -eq 0 ]; then
      date -u +%FT%TZ >"$STATE_DIR/created"
      grep -qx "$DEMO_NEW_SLUG" "$DEMO_LIST" || echo "$DEMO_NEW_SLUG" >>"$DEMO_LIST"
      echo "demo-daily: created $DEMO_NEW_SLUG and added it to $DEMO_LIST"
    else
      failures+=("$DEMO_NEW_SLUG (create)")
    fi
  fi
fi

if [ "${#failures[@]}" -eq 0 ]; then
  echo "demo-daily: done"
  exit 0
fi
echo "demo-daily: failed for ${failures[*]}"
if [ -z "$DRY_RUN" ] && [ -z "$RUN" ]; then
  printf 'The nightly demo job failed for: %s\nSee: journalctl -u mediease-demo-daily -n 50\n' \
    "${failures[*]}" | $COMPOSE run --rm --no-deps -T api \
    python -m mediease_api.delivery.cli.ops_alert --subject "demo-daily failed" >/dev/null 2>&1
fi
exit 1
