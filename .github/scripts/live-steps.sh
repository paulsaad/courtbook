#!/usr/bin/env bash
# The production (live) database rollout: groups, and the units inside each, in their ONLY allowed order. Single source
# for .github/workflows/live-db.yml, live-apply.sh and their tests.
#   live-steps.sh --list                 the groups, in order
#   live-steps.sh --authorize <group>    the phrase Paul types for it
#   live-steps.sh --before <group>       every migration file that must be in place before it (0001 to the group's start)
#   live-steps.sh <group>                its units, one line each:
#       unit|<id>|migrate|<files,comma>|<preflight> <mode>|<postcheck> <mode>|<the one row its postcheck may leave red, or ->
#       unit|<id>|set|<file>|<preflight> <mode> or -|<postcheck> <mode>|-
#
# Why this order and not the numbers (rehearsed from 0077 and from 0093, 29 Dec):
#   production is first made exactly the repository's 0077 (line ends, two rights): later files compare it (rehearsed 30 Dec).
#   0105-0110 and 0114 (payment tables, inert) come after 0112: their preflight requires it, and 0115 onwards needs them.
#   demo clubs are hidden as soon as the rule exists (0078), before anything of the new website is public (30 Dec).
#   photo uploads are paused before 0111, which lands as schema only (uploads are a separate, later authorization).
#   0126 needs the NEW website serving (0125 gives it its functions, 0126 closes the old reads): it starts group F.
#   the legacy booking doors are closed before 0136: every check from there on requires it (Paul, 29 Dec).
#   0157 and 0158 stay in one group: on Supabase the platform's own grant on pg_net's queue keeps one row of 0157's
#   postcheck red; 0158 makes it harmless (no secret is queued) and its postcheck must be clean (staging run #401).
set -euo pipefail
GROUPS_="A-0078-0093 B-0099-0104 C-0111-0112 D-0105-0114 E-0115-0125 F-0126-0135 G-0136-0149 H-0150-0162 I-0163-0174 J-0175-0178"
L=supabase/live
members() {   # unit ids in order; "x-y" is one unit of several files; "set:" is a setting
  case "$1" in
    A-0078-0093) echo "set:exact-0077 launch1 0085 rc 0093" ;;
    B-0099-0104) echo "set:demo-hidden 0099 0100 0101 0102 0103 0104" ;;
    C-0111-0112) echo "set:photos-paused 0111 0112" ;;
    D-0105-0114) echo "0105 0106 0107 0108 0109 0110 0114" ;;
    E-0115-0125) echo "0115 0116 0117 0118 0119 0121 0122 0123 0124 0125" ;;
    F-0126-0135) echo "0126 0127 0128 0129 0130 0132 0133 0134 0135" ;;
    G-0136-0149) echo "set:legacy-closed 0136 0137 0138 0139 0140 0141 0142 0143 0144 0145 0146 0147 0148 0149" ;;
    H-0150-0162) echo "0150 0151 0152 0153 0154 0155 0156 0157 0158 0159 0160 0161 0162" ;;
    I-0163-0174) echo "0163 0164 0165 0166 0167 0168 0169 0170 0171 0172 0173 0174" ;;
    J-0175-0178) echo "0175 0176 0177 0178" ;;
    *) echo "::error::unknown group '$1' (groups: $GROUPS_)" >&2; return 1 ;;
  esac
}
authorize_for() {
  case "$1" in
    D-0105-0114) echo "apply production group D-0105-0114 inactive payment tables" ;;
    G-0136-0149) echo "apply production group G-0136-0149 and close the legacy booking route" ;;
    *) members "$1" >/dev/null && echo "apply production group $1" ;;
  esac
}
nums_of() { case "$1" in launch1) echo "0078 0079 0080 0081 0082 0083 0084" ;; rc) echo "0086 0087 0088 0089 0090 0091 0092" ;; set:*) ;; *) echo "$1" ;; esac; }
file_of() { set -- supabase/migrations/"$1"_*.sql; [ "$#" = 1 ] && [ -f "$1" ] || { echo "::error::expected exactly one migration file, found: $*" >&2; return 1; }; echo "$1"; }
one() { set -- $1; [ "$#" = 1 ] && [ -f "$1" ] || { echo "::error::expected exactly one check file, found: $*" >&2; return 1; }; echo "$1"; }
check_of() {   # <unit> preflight|postcheck
  case "$1" in
    launch1) [ "$2" = preflight ] && echo "$L/launch1_preflight_live.sql part1" || echo "$L/launch1_postcheck_live.sql all" ;;
    0085) echo "$L/0085_$2.sql $([ "$2" = preflight ] && echo part1 || echo all)" ;;
    rc)   echo "$L/rc_0086_0091_$2.sql $([ "$2" = preflight ] && echo part1 || echo all)" ;;
    0093) echo "$L/pilot_0093_$2.sql $([ "$2" = preflight ] && echo part1 || echo all)" ;;
    0099) echo "$L/staff_moves_$2.sql status" ;;
    0103) echo "$L/privileges_0103_$2.sql all" ;;
    0105|0106|0107|0108|0109|0110|0114) echo "$(one "$L/l080_$1_$2.sql") status" ;;
    0136) echo "$L/c090_0136_$2.sql status" ;;
    set:exact-0077) [ "$2" = preflight ] && echo - || echo "$L/production_exact_0077_check.sql status" ;;
    set:demo-hidden) [ "$2" = preflight ] && echo - || echo "$L/production_demo_hidden_check.sql status" ;;
    set:photos-paused) [ "$2" = preflight ] && echo - || echo "$L/production_photos_paused_check.sql status" ;;
    set:legacy-closed) echo "$L/b080_switch_$2.sql status" ;;
    *) local c; c=$(one "$L/*_$1_$2.sql") || return 1; echo "$c status" ;;
  esac
}
plan() {
  local us u files n f pre post
  us=$(members "$1") || return 1
  for u in $us; do
    pre=$(check_of "$u" preflight) || return 1; post=$(check_of "$u" postcheck) || return 1
    for f in "${pre%% *}" "${post%% *}"; do [ "$f" = - ] || [ -f "$f" ] || { echo "::error::check file $f is missing" >&2; return 1; }; done
    case "$u" in
      set:exact-0077) echo "unit|$u|set|supabase/recovery/production_exact_0077.sql|$pre|$post|-" ;;
      set:demo-hidden) echo "unit|$u|set|supabase/recovery/production_demo_hidden.sql|$pre|$post|-" ;;
      set:photos-paused) echo "unit|$u|set|supabase/recovery/0111_pause_photo_uploads.sql|$pre|$post|-" ;;
      set:legacy-closed) echo "unit|$u|set|supabase/recovery/b080_legacy_switch_close.sql|$pre|$post|-" ;;
      *) files=""; for n in $(nums_of "$u"); do f=$(file_of "$n") || return 1; files="$files,$f"; done
         echo "unit|$u|migrate|${files#,}|$pre|$post|$([ "$u" = 0157 ] && echo "nobody but the database owner reads pg_net's queue (the bearer header)" || echo -)" ;;
    esac
  done
}
case "${1:-}" in
  --list) echo "$GROUPS_" ;;
  --authorize) authorize_for "${2:?group}" ;;
  --before)
    members "${2:?group}" >/dev/null
    for f in supabase/migrations/*.sql; do n=$(basename "$f"); [ "$((10#${n:0:4}))" -le 77 ] && echo "$n"; done
    for g in $GROUPS_; do [ "$g" = "$2" ] && break; for u in $(members "$g"); do for n in $(nums_of "$u"); do basename "$(file_of "$n")"; done; done; done ;;
  "") echo "usage: live-steps.sh <group> | --list | --authorize <group> | --before <group>" >&2; exit 1 ;;
  *) out=$(plan "$1") && [ -n "$out" ] || exit 1; echo "$out" ;;
esac
