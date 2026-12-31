#!/usr/bin/env bash
# The first 0.9.0 file (0136) needs a verified staging backup (WS10/WS13, 14 Dec): 'evidence' = '<backup run id>
# <sha256>' of a kept, restore-verified staging backup at most 12 h old (the placement job checked it with
# staging-backup-proof.py), taken after the last applied migration, at staging's stage now. Later files rely on it.
#
# staging-db.yml runs this twice for 0136 (15 Dec, review of #492/#493, F1): in the step "0136: verified staging
# backup before anything is written", BEFORE any statement that changes the database (the job's first write is the
# marker initialisation in "Refuse a database that is not ours to initialise"), and again inside the apply step.
# Its own queries run in read-only transactions. Exit 0 with one line, 1 with one ::error:: reason.
#   env: DB, BACKUP_OK, BACKUP_LINE, BACKUP_CREATED, BACKUP_STAGE (the placement job's outputs)
set -u
export PGOPTIONS="-c default_transaction_read_only=on"
[ "${BACKUP_OK:-}" = true ] || { echo "::error::0136 needs a verified staging backup: evidence must be '<backup run id> <sha256>' of a kept staging backup at most 12 h old (${BACKUP_LINE:-not checked}). Nothing was applied."; exit 1; }
echo "${BACKUP_CREATED:-}" | grep -qE '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' || { echo "::error::0136: the backup's start time is unknown. Nothing was applied."; exit 1; }
after_b=$(psql "$DB" -X -At -c "select count(*) from staging_meta.applied where applied_at >= '$BACKUP_CREATED'::timestamptz") \
  || { echo "::error::0136: staging_meta.applied could not be read. Nothing was applied."; exit 1; }
[ "$after_b" = 0 ] || { echo "::error::0136: a migration was applied after the backup started ($BACKUP_CREATED); take a new backup. Nothing was applied."; exit 1; }
# the backup's recorded stage must be staging's stage now (same filter as db-backup.yml), i.e. 0135
now_stage=$(psql "$DB" -X -At -c "select count(*) || '|' || coalesce(max(name), 'none') from staging_meta.applied where name ~ '^[0-9]{4}_[a-z0-9_]+[.]sql$'") \
  || { echo "::error::0136: staging's stage could not be read. Nothing was applied."; exit 1; }
[ -n "${BACKUP_STAGE:-}" ] && [ "$BACKUP_STAGE" = "$now_stage" ] \
  || { echo "::error::0136: the backup's stage (${BACKUP_STAGE:-not recorded}) is not staging's stage now ($now_stage); take a new backup. Nothing was applied."; exit 1; }
echo "0136: verified staging backup ok, stage $now_stage ($BACKUP_LINE)"
