# Planted defects for the negative controls (CONTROL=…) that cannot silently fail to apply (review of #441 at
# 84c9c0d6). Source it after PSQL is set. Every helper either applies the defect AND proves it is in place, printing
#   MUTATION APPLIED: CONTROL=<name> <what> (<proof>)
# or stops the whole suite with exit 3, printing
#   MUTATION NOT APPLIED (CONTROL=<name>): <why> / CONTROL NOT APPLIED: the suite did not run
# Before, a suite's mutation ran through a q() wrapper whose pipeline (… | tail -1) always succeeded: a stale pattern
# printed an error nobody read, the suite ran UNMUTATED and passed. The controls runner also requires the APPLIED line.
#   mutate_fn   DB FUNCTION OLD NEW      OLD replaced by NEW in the function's definition (regproc name, or a full
#                                        signature when overloaded); refused when OLD is absent, the definition does
#                                        not change, NEW is not in the new definition or OLD is still there
#   mutate_text DB LABEL ORIGINAL CHANGED  a whole changed definition (from sed/grep on ORIGINAL), applied; refused if
#                                        CHANGED is empty or equals ORIGINAL
#   mutate_sql  DB LABEL SQL CHECK       SQL applied, then CHECK (a query) must answer t
#   mutate_note LABEL CHECK_CMD          a defect outside the database (a flag, a file): CHECK_CMD must succeed
#   mutation_required                    after the CONTROL case: CONTROL set and nothing applied → exit 3
MUTATIONS=${MUTATIONS:-0}
mut_fail() {
  echo "MUTATION NOT APPLIED (CONTROL=${CONTROL:-unset}): $*"
  echo "CONTROL NOT APPLIED: the suite did not run"
  exit 3
}
mut_ok() { MUTATIONS=$((MUTATIONS + 1)); echo "MUTATION APPLIED: CONTROL=${CONTROL:-unset} $*"; }

mutate_fn() {
  local db=$1 fn=$2 old=$3 new=$4 out
  [ -n "$old" ] || mut_fail "$fn: empty text to replace"
  out=$(${PSQL:-psql} -X -q -At -d "$db" -v ON_ERROR_STOP=1 -v fn="$fn" -v old="$old" -v new="$new" 2>&1 <<'SQL'
select set_config('mut.fn', :'fn', false) is null, set_config('mut.old', :'old', false) is null, set_config('mut.new', :'new', false) is null;
do $m$
declare fn text := current_setting('mut.fn'); old text := current_setting('mut.old'); new text := current_setting('mut.new');
        o oid; d text; d2 text; k int;
begin
  o := case when position('(' in fn) > 0 then to_regprocedure(fn)::oid else to_regproc(fn)::oid end;
  if o is null then raise exception 'mutation: function % not found', fn; end if;
  d := pg_get_functiondef(o);
  k := (length(d) - length(replace(d, old, ''))) / length(old);
  if k = 0 then raise exception 'mutation: the text to replace is not in % (a stale pattern)', fn; end if;
  execute replace(d, old, new);
  d2 := pg_get_functiondef(o);
  if d2 = d then raise exception 'mutation: % did not change', fn; end if;
  if new <> '' and position(new in d2) = 0 then raise exception 'mutation: the new text is not in % after applying', fn; end if;
  if position(old in new) = 0 and position(old in d2) > 0 then raise exception 'mutation: the old text is still in %', fn; end if;
  raise notice 'mutation-proof % % %', k, left(md5(d), 8), left(md5(d2), 8);
end $m$;
SQL
  ) || mut_fail "$fn: $(echo "$out" | grep -m1 -E 'ERROR|mutation' | sed 's/^.*ERROR:  //')"
  local proof; proof=$(echo "$out" | grep -o 'mutation-proof.*' | tail -1)
  [ -n "$proof" ] || mut_fail "$fn: no proof from the database"
  set -- $proof
  mut_ok "$fn: $2 occurrence(s) replaced (definition md5 $3 → $4)"
}

mutate_text() {
  local db=$1 label=$2 original=$3 changed=$4 out
  [ -n "$original" ] || mut_fail "$label: the original definition is empty"
  [ -n "$changed" ] || mut_fail "$label: the changed definition is empty"
  [ "$changed" != "$original" ] || mut_fail "$label: the pattern did not change the definition (a stale pattern)"
  out=$(printf '%s\n' "$changed" | ${PSQL:-psql} -X -q -d "$db" -v ON_ERROR_STOP=1 2>&1) || mut_fail "$label: $(echo "$out" | grep -m1 ERROR)"
  mut_ok "$label: changed definition applied ($(printf '%s' "$original" | md5sum | cut -c1-8) → $(printf '%s' "$changed" | md5sum | cut -c1-8))"
}

mutate_sql() {
  local db=$1 label=$2 sql=$3 check=$4 out got
  out=$(${PSQL:-psql} -X -q -At -d "$db" -v ON_ERROR_STOP=1 -c "$sql" 2>&1) || mut_fail "$label: $(echo "$out" | grep -m1 ERROR)"
  got=$(${PSQL:-psql} -X -q -At -d "$db" -v ON_ERROR_STOP=1 -c "$check" 2>&1 | tail -1)
  [ "$got" = t ] || mut_fail "$label: applied, but its check did not hold (got [$got])"
  mut_ok "$label (checked)"
}

mutate_note() {
  local label=$1; shift
  "$@" >/dev/null 2>&1 || mut_fail "$label: its check failed"
  mut_ok "$label (checked)"
}

mutation_required() {
  [ -z "${CONTROL:-}" ] && return 0
  [ "${MUTATIONS:-0}" -gt 0 ] || mut_fail "CONTROL=$CONTROL was requested but no mutation was applied"
}
