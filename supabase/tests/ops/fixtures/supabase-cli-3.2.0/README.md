# Supabase CLI 3.2.0 dump scripts (verbatim)

`dump_schema.sh` and `dump_data.sh` are the `dumpSchemaScript` and `dumpDataScript` strings of
`apps/cli/src/command-internal/pg-dump.scripts.ts` in github.com/supabase/cli at tag v3.2.0
(commit c3c7a586b11b6605358177efabbc1b1cb7589b23), the version `db-backup.yml` pins. MIT licence, © Supabase.

`supabase db dump` (schema) runs `dump_schema.sh` with `EXTRA_SED=/^--/d` unless `--keep-comments` is given
(`pg-dump.env.ts` buildSchemaDumpEnv): every line that starts with `--` is deleted, including lines inside function
bodies. `supabase/tests/ops/cli_dump_rehearsal.sh` runs these scripts locally to rehearse what the backup keeps.
