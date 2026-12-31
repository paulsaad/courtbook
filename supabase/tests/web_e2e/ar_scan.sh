# E2E_HOOK for run.sh (sourced, with the website and API up): the Arabic page scan (ar_scan.mjs)
echo "== ar_scan"
node supabase/tests/web_e2e/ar_scan.mjs || fail=1
