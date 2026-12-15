import re, os, subprocess, json, collections
import sys; root=sys.argv[1] if len(sys.argv)>1 else '.'
calls=collections.defaultdict(set)
for d in ['mobile/app','mobile/lib','mobile/components']:
    for dp,_,fs in os.walk(os.path.join(root,d)):
        for f in fs:
            if not f.endswith(('.ts','.tsx')): continue
            p=os.path.join(dp,f); s=open(p).read()
            for m in re.finditer(r'rpc\(\s*"([a-z_0-9]+)"',s): calls[m.group(1)].add(os.path.relpath(p,root+'/mobile'))
            for m in re.finditer(r'call\(\s*"([a-z_0-9]+)"',s): calls[m.group(1)].add(os.path.relpath(p,root+'/mobile'))
def defined_in(dirpath):
    out={}
    for f in sorted(os.listdir(dirpath)):
        if f.endswith('.sql'):
            for m in re.finditer(r'create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z_0-9]+)\s*\(', open(os.path.join(dirpath,f)).read(), re.I):
                out.setdefault(m.group(1).lower(), []).append(f[:4])
    return out
mig=defined_in((sys.argv[2] if len(sys.argv)>2 else '.')+'/supabase/migrations'); dr=defined_in((sys.argv[2] if len(sys.argv)>2 else '.')+'/supabase/drafts')
q=lambda sql: subprocess.run(['sudo','-u','postgres','psql','-X','-d','att_c9','-Atc',sql],capture_output=True,text=True).stdout.strip()
rows=[]
for fn in sorted(calls):
    info=q(f"select string_agg(pg_get_function_identity_arguments(p.oid)||' -> '||pg_get_function_result(p.oid)||' | '||case when prosecdef then 'definer' else 'invoker' end||' | auth='||has_function_privilege('authenticated',p.oid,'execute')||' anon='||has_function_privilege('anon',p.oid,'execute'), ' ;; ') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname='{fn}'")
    m=[x for x in mig.get(fn,[]) if x<='0135']; d=dr.get(fn,[])
    stage='0.8.0 (≤0135)' if m and not d else ('0.9.0 only ('+','.join(d)+')' if d and not m else ('≤0135, redefined '+','.join(d) if d else 'NOT FOUND'))
    rows.append((fn, stage, info or 'MISSING AT FINAL STAGE', sorted(calls[fn])))
print(json.dumps(rows))
