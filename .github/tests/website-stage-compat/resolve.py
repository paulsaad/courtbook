#!/usr/bin/env python3
"""Turn a website's extracted Supabase calls into the list check.py verifies, accounting for EVERY call the extractor
could not read on its own. Nothing is dropped silently: each unresolved call site must be covered by a reviewed entry in
manual.json (or by the F1 rule below), or this step fails.

  resolve.py <raw.json> <manual.json> <catalog.json> <src dir> <out.json>

Rules, all fail-closed:
  1. Unresolved sites. A call whose function name is not a literal, whose arguments or row are not an object literal, or
     whose filter/row keys are computed, needs an entry with the same file, kind and name (table or function; null for a
     dynamic function name). The entry says how many such sites it covers; more sites in the code than reviewed fails.
     Each site's fingerprint (extract.mjs: the call's tokens plus the declarations its arguments use, one level deep)
     must be one the entry records as reviewed: a reviewed call whose arguments change fails until it is reviewed again
     and its new fingerprint recorded.
  2. Dynamic names. An entry for rpc(fn, args) lists the wrapper(s) that pass fn ("run", "call", ...) and every call
     through them. The wrapper calls are re-read from the file (or from "via", where the calls are written): a call
     through a wrapper that is not in the entry, or whose first argument is not a string literal, fails.
  3. Function-name literals. Every string literal in src/ (tests excluded) that names a database function at the stage
     checked must be accounted for: an extracted rpc call, an entry's call, or the F1 rule. A new helper that calls the
     database through a variable is caught here even before any wrapper is reviewed.
  F1 (#101, integrated as 0099): moveBooking(db, args, seen) makes two non-literal move_booking_priced calls: the
  5-argument fallback (always checked) and the 8-argument call (checked when F1_SQL=1, i.e. both stages >= 0099; below
  0099 it is reported as not checked, by design, because the page falls back to the 5-argument call). Both calls are
  bound to their reviewed fingerprints (F1_REVIEWED) the same way.
Limits (printed with every run): a call is checked for existence, columns, argument names, grants and the PRESENCE of a
permissive RLS policy for the command. Whether that policy's condition lets this caller touch these rows is NOT checked
here; the database suites (run.sh, the races, security.sh) cover that.
"""
import json, os, re, sys

raw, manual, catalog, src, out = sys.argv[1:6]
calls = json.load(open(raw)); entries = json.load(open(manual)); cat = json.load(open(catalog))
functions = set((cat.get("functions") or {}).keys())
f1_sql = os.environ.get("F1_SQL") == "1"
problems, notes, keep, used_fns = [], [], [], set()

def read(rel):
    p = os.path.join(src, rel)
    return open(p, encoding="utf-8").read() if os.path.exists(p) else None

def unresolved(x):
    return (x["kind"] == "rpc" and x.get("fn") is None) or bool(x.get("unresolved")) or any(o.get("unresolved") for o in x.get("ops", []))

F1_FALLBACK = ["p_booking", "p_court", "p_start", "p_end", "p_expected_price"]
F1_CALL = F1_FALLBACK + ["p_seen_court", "p_seen_start", "p_seen_end"]
F1_REVIEWED = {"54e43a091fdc50e7", "ca014aff6ec4a339"}   # moveBooking.ts as reviewed in #101 / 0099
def changed(x, reviewed, what):
    problems.append(f"CHANGED since review: {x['file']}:{x['line']} {x.get('expr', '')} — fingerprint {x.get('fp')} is not "
                    f"among the reviewed {sorted(reviewed)} for {what}; review the call and record its new fingerprint")
def f1(x):
    if not (x["kind"] == "rpc" and x.get("fn") == "move_booking_priced" and x.get("unresolved")): return None
    if x.get("fp") not in F1_REVIEWED: changed(x, F1_REVIEWED, "the F1 rule"); return []
    if x["unresolved"].startswith("not an object literal (args)"):
        return [dict(x, keys=F1_FALLBACK, unresolved=None, file=x["file"] + " (F1 fallback, resolved)")]
    if x["unresolved"].startswith("spread or computed property (...seen)"):
        if f1_sql: return [dict(x, keys=F1_CALL, unresolved=None, file=x["file"] + " (F1 call, resolved)")]
        notes.append(f"{x['file']}:{x['line']} F1 8-argument move not checked below 0099 (the page falls back to the 5-argument call, which is checked)")
        return []
    return None

# 1. unresolved sites, counted per (file, kind, name)
sites = {}
for x in calls:
    if not unresolved(x): keep.append(x); continue
    r = f1(x)
    if r is not None:
        keep += r; used_fns.add("move_booking_priced"); continue
    key = (x["file"], x["kind"], x.get("fn") if x["kind"] == "rpc" else x.get("table"))
    sites.setdefault(key, []).append(x)
by_key = {(e["file"], e["kind"], e["name"]): e for e in entries}
for key, xs in sorted(sites.items(), key=lambda kv: str(kv[0])):
    e = by_key.get(key)
    where = ", ".join(f"{x['file']}:{x['line']}" for x in xs)
    if e is None:
        why = xs[0].get("unresolved") or [o.get("unresolved") for o in xs[0].get("ops", []) if o.get("unresolved")]
        problems.append(f"UNMAPPED call ({key[1]} {key[2] or '<name not a literal>'}) at {where}: {why}"); continue
    if len(xs) > e["sites"]:
        problems.append(f"MORE unresolved sites than reviewed for {key}: {len(xs)} in the code, {e['sites']} in manual.json ({where})"); continue
    stale = [x for x in xs if x.get("fp") not in set(e.get("fingerprints") or [])]
    for x in stale: changed(x, e.get("fingerprints") or [], f"{key}")
    if stale: continue
    # 2. dynamic names: re-read every wrapper call
    if e["name"] is None and e["kind"] == "rpc":
        # 'also' (opt-in): further files where the same wrapper is called (e.g. defined and used in the entry's own file,
        # and passed to helpers in 'via'); every wrapper call in each is re-read and must be mapped, like the 'via' file's
        where = [e.get("via") or e["file"]] + [f for f in e.get("also", []) if f != (e.get("via") or e["file"])]
        texts = {w_: read(w_) for w_ in where}
        lost = [w_ for w_, t_ in texts.items() if t_ is None]
        if lost: problems.append(f"{e['file']}: file(s) {lost} not found"); continue
        # a helper file used by several entries ("via") may make any of their calls
        mapped = {(c["fn"], tuple(sorted(c["keys"]))) for o in entries if o["kind"] == "rpc" and o["name"] is None
                  and (o.get("via") or o["file"]) == (e.get("via") or e["file"]) for c in o["calls"]}
        for src_, text in texts.items():
            for w in e.get("wrappers", []):
                for m in re.finditer(r"(?<![\w.])" + re.escape(w) + r"\(\s*([^,)]*)", text):
                    first = m.group(1).strip()
                    if re.match(r"^fn\b", first): continue          # the wrapper's own definition or pass-through
                    lit = re.match(r'^"([a-z_0-9]+)"$', first)
                    if not lit:
                        problems.append(f"{src_}: {w}({first}, ...) — the function name is not a literal"); continue
                    obj = re.match(r'\s*,\s*\{([^}]*)\}', text[m.end():m.end() + 400])
                    if not obj:
                        problems.append(f"{src_}: {w}(\"{lit.group(1)}\", ...) — arguments not an object literal"); continue
                    keys = tuple(sorted(set(re.findall(r'(p_[a-z_0-9]+)\s*:', obj.group(1)))))
                    if (lit.group(1), keys) not in mapped:
                        problems.append(f"UNMAPPED wrapper call {w}(\"{lit.group(1)}\", {{{', '.join(keys)}}}) in {src_} (entry for {e['file']})")
        # only the calls this version of the website actually makes
        text = "\n".join(texts.values())
        present = [c for c in e["calls"] if f'"{c["fn"]}"' in text]
    else:
        present = e["calls"]
    for c in present:
        keep.append(dict(c, file=f"{e['file']} (reviewed mapping)", line=xs[0]["line"]))
        if c["kind"] == "rpc": used_fns.add(c["fn"])

# 3. every function-name literal in src/ is accounted for
used_fns |= {x["fn"] for x in keep if x["kind"] == "rpc" and x.get("fn")}
for root, _, files in os.walk(src):
    for f in files:
        if not re.search(r"\.(ts|tsx|js|mjs)$", f) or re.search(r"\.test\.(ts|tsx)$", f): continue
        p = os.path.join(root, f); rel = os.path.relpath(p, src)
        for m in re.finditer(r'["\'`]([a-z][a-z0-9_]*_[a-z0-9_]+)["\'`]', open(p, encoding="utf-8").read()):
            name = m.group(1)
            if name in functions and name not in used_fns:
                problems.append(f"UNACCOUNTED function name \"{name}\" in {rel}: not an extracted call and not in the reviewed mapping")
                used_fns.add(name)   # once

json.dump(keep, open(out, "w"))
unres = sum(len(v) for v in sites.values())
print(f"resolve: {len(calls)} extracted calls; {unres} unresolved sites, all covered by manual.json" if not problems
      else f"resolve: {len(calls)} extracted calls; {unres} unresolved sites")
for n in notes: print(f"  note: {n}")
print("  limit: RLS is checked for a permissive policy's presence, not for whether its condition admits this caller's rows")
if problems:
    print(f"RESOLVE FAILED: {len(problems)} call(s) not accounted for — map them in manual.json after review, or fix the call")
    for p in problems: print(f"  - {p}")
    sys.exit(1)
