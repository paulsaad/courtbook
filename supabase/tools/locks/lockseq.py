# Lock sequence extractor (WS2, 9 Dec): for every plpgsql function in public, the row and table locks it takes, in
# text order (FOR UPDATE/SHARE/NO KEY UPDATE/KEY SHARE selects, UPDATE statements, advisory and table locks). A reading
# aid for the lock-order review, not proof: calls into other functions and triggers are not followed, and NOWAIT locks
# are listed like waiting ones. The proof is supabase/tests/locks/lock_audit.mjs (real sessions).
#   python3 supabase/tools/locks/lockseq.py <database> <out.json>
import re, sys, subprocess, json
q = """select p.proname, pg_get_function_identity_arguments(p.oid), p.prosrc from pg_proc p
where p.pronamespace='public'::regnamespace and p.prolang=(select oid from pg_language where lanname='plpgsql')"""
out = subprocess.run(["sudo","-u","postgres","psql","-X","-At","-d",sys.argv[1],"-F","\x1f","-R","\x1e","-c",q],capture_output=True,text=True).stdout
res={}
for rec in out.split("\x1e"):
    if not rec.strip(): continue
    name,args,src = rec.split("\x1f",2)
    src = re.sub(r"--[^\n]*","",src)
    seq=[]
    for st in re.split(r";", src):
        s=" ".join(st.split()).lower()
        m=re.search(r"\bfor (update|share|no key update|key share)\b", s)
        if m and " from " in s:
            t=re.search(r"\bfrom\s+(?:public\.)?([a-z_]+)", s)
            if t: seq.append(f"{t.group(1)}:{m.group(1).replace(' ','_')}")
            continue
        m=re.match(r".*?\bupdate\s+(?:public\.)?([a-z_]+)\s+(?:[a-z_]+\s+)?set\b", s)
        if m and not s.startswith("raise"): seq.append(f"{m.group(1)}:upd"); continue
        m=re.search(r"pg_advisory_xact_lock\w*\(([^)]*)\)", s)
        if m: seq.append(f"advisory({m.group(1)[:40]})")
        m=re.search(r"\block table\s+(?:public\.)?([a-z_]+)", s)
        if m: seq.append(f"{m.group(1)}:TABLE")
    calls=sorted(set(re.findall(r"\b(?:perform|select|:=)\s+(?:\*\s+from\s+)?([a-z_]+)\(", " ".join(src.lower().split()))))
    if seq: res[f"{name}({args})"]={"seq":seq}
json.dump(res, open(sys.argv[2],"w"), indent=1)
print(len(res), "functions take row/table locks")
