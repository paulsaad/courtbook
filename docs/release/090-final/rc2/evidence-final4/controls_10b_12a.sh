set -u
FROZEN=233947bbd94a274336884c8202bb41f18b8a0403; DRAFTS=c625f7db90824d68f3d0cc49d00d108410386e5e; APPROVED_TREE=4697cca652fd69cd8d5994f3067a3f171ffd3d13
G="git -c user.name=ctl -c user.email=ctl@example.test"; R=.github/tests/website-stage-compat/deployed-stages.txt
rec4() { python3 -I scripts/release/stage-record.py expected <(git show $FROZEN:$R) supabase/migrations 49600000203 $(printf 'ab%.0s' $(seq 32)) > $R.n && mv $R.n $R; }
mk() { git reset -q --hard $FROZEN; [ "$1" = rec ] && rec4; eval "$2"; git add -A -f; $G commit -qm "control: $3" >/dev/null; git rev-parse HEAD; }
pf() { bash scripts/release/post-freeze-check.sh "$1" "$2" > /tmp/pf.out 2>&1; rc=$?; echo "rc=$rc $(grep -oE 'POST-FREEZE: [A-Z]+' /tmp/pf.out | head -1) [$(grep -oE '\.github/workflows/mobile-build.yml|mobile/eas.json|docs/release/090-final/notes.md|\.github/tests/website-stage-compat/deployed-stages.txt' /tmp/pf.out | sort -u | tr '\n' ' ')]"; }
declare -A MUT=(
 [10b-comment]='printf "# EXPO_PUBLIC_FEE_PAYMENTS: \"1\"  # check\n" >> .github/workflows/mobile-build.yml'
 [10b-workflow-active]='python3 -c "p=\".github/workflows/mobile-build.yml\"; s=open(p).read(); a=\"  build:\n    name: EAS build\n    runs-on: ubuntu-latest\n    needs: target\n\"; assert s.count(a)==1; open(p,\"w\").write(s.replace(a, a+\"    env:\n      EXPO_PUBLIC_FEE_PAYMENTS: \\\"1\\\"\n\"))"'
 [10b-eas-active]='python3 -c "import json;p=\"mobile/eas.json\";e=json.load(open(p));e[\"build\"][\"staging\"].setdefault(\"env\",{})[\"EXPO_PUBLIC_FEE_PAYMENTS\"]=\"1\";open(p,\"w\").write(json.dumps(e,indent=2)+\"\n\")"'
 [12a-prep-doc]='mkdir -p docs/release/090-final; echo x > docs/release/090-final/notes.md')
echo "Controls 10b and 12a against the EXACT approved release (15 Dec, Main). Frozen = numbered #498 $FROZEN (tree $APPROVED_TREE)."
echo "Gates: post-freeze-check.sh <frozen #498> <build> (after the freeze); post-freeze-check.sh <drafts #497> <promoted> and the"
echo "freeze identity check (commit and tree must be exactly #498's) before the freeze."
c=$(mk rec : genuine); echo "GENUINE  record 4 only                          after: $(pf $FROZEN $c)"
for base in rec none; do for k in 10b-comment 10b-workflow-active 10b-eas-active 12a-prep-doc; do
  c=$(mk $base "${MUT[$k]}" "$k-$base"); [ "$(git diff --name-only $FROZEN $c | grep -vc website-stage-compat)" -ge 1 ] || { echo "SETUP FAILED $k $base"; continue; }
  t=$(git rev-parse "$c^{tree}")
  echo "$k ($([ $base = rec ] && echo 'with record 4' || echo 'alone        '))  after: $(pf $FROZEN $c)  before: $(pf $DRAFTS $c)  identity: tree ${t:0:8} $([ $t = $APPROVED_TREE ] && echo ACCEPTED || echo refused)"
done; done
env=$(git show $(mk none "${MUT[10b-workflow-active]}" probe):.github/workflows/mobile-build.yml | python3 -c "import yaml,sys; print(yaml.safe_load(sys.stdin)['jobs']['build'].get('env'))")
echo "check: the active workflow control sets the build job env to $env (a real setting, not a comment)"
git reset -q --hard $FROZEN
