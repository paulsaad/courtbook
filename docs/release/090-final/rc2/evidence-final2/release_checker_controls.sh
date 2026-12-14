set -u
R=/home/claude/fin3; N=1046676ced1d020af986cace57cc26ef2b9995d5; F=2cdecdb6b4a279b4e37b4b43cefbd07f0de76265; CR=8ecb13091bfb8ee4250a2c0c3a4597f343437876
W=/tmp/ctlw; git -C $R worktree remove --force $W 2>/dev/null; git -C $R worktree add -q --detach $W $N
cd $W
ctl() { name=$1; shift
  git reset -q --hard $N; git clean -qfd; eval "$@"; git add -A; git -c user.name=ctl -c user.email=c@x commit -qm "ctl $name" >/dev/null
  rv=$(CONTRACT_REF=$CR bash $R/scripts/release/release-verify.sh HEAD numbered --integrated 2>&1 | tail -1)
  pf=$(bash $R/scripts/release/post-freeze-check.sh $F HEAD 2>&1 | tail -1)
  why=$(CONTRACT_REF=$CR bash $R/scripts/release/release-verify.sh HEAD numbered --integrated 2>&1 | grep -m3 "^DIFFERS" | cut -c10-80 | tr '\n' ';')
  r1=$(echo "$rv" | grep -q FAIL && echo refused || echo PASSED); r2=$(echo "$pf" | grep -q PASS && echo PASSED || echo refused)
  printf "%-62s release-verify: %-8s post-freeze: %-8s  %s\n" "$name" "$r1" "$r2" "$why"; }
ctl "C0 genuine numbered revision (must pass)" true
ctl "C1 requirements.json: one byte" "sed -i '0,/{/s/{/{ /' mobile/release/requirements.json"
ctl "C2 requirements.json edited AND contract rewritten to its sha" "sed -i '0,/{/s/{/{ /' mobile/release/requirements.json; python3 -c \"import json,hashlib;p='docs/release/090/release-contract-090.json';c=json.load(open(p));c['app']['requirementsSha256']['numbered']=hashlib.sha256(open('mobile/release/requirements.json','rb').read()).hexdigest();json.dump(c,open(p,'w'),indent=2)\""
ctl "C3 0135 (applied history): one byte" "echo '-- x' >> supabase/migrations/0135_push_token_possession.sql"
ctl "C4 0100 (applied history) deleted" "git rm -q supabase/migrations/0100_*.sql"
ctl "C5 extra migration 0150" "echo 'select 1;' > supabase/migrations/0150_extra.sql"
ctl "C6 0137 and 0138 contents swapped" "a=\$(ls supabase/migrations/0137_*); b=\$(ls supabase/migrations/0138_*); cp \$a /tmp/sw; cp \$b \$a; cp /tmp/sw \$b"
ctl "C7 0136 renamed" "git mv supabase/migrations/0136_club_roles.sql supabase/migrations/0136_club_roles_x.sql"
ctl "C8 0001-0135 digest literal edited in promote_090.sh" "sed -i 's/9d690edf56c022ce/0000000000000000/g' supabase/tools/promotion/promote_090.sh"
ctl "C9 a draft put back next to the numbered files" "mkdir -p supabase/drafts; git show $F:supabase/drafts/0140_club_roles.sql > supabase/drafts/0140_club_roles.sql"
git -C $R worktree remove --force $W
