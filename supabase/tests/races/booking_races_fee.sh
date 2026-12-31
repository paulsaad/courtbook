#!/usr/bin/env bash
# booking_races.sh at a fee_online club (M12.1, FEE=1), as its own CI entry (ci-suites.txt cannot set variables).
exec env FEE=1 bash "$(dirname "$0")/booking_races.sh" "$@"
