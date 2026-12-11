#!/usr/bin/env python3
"""Prints phone_vectors.json as a SQL VALUES list (input, expected, kind) for customers.sh C0. kind is digits, query or
match (expected 'true'/'false'). Literals are quoted SQL strings; nothing else is interpolated."""
import json, os, sys
v = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "phone_vectors.json"), encoding="utf-8"))
lit = lambda t: "'" + t.replace("'", "''") + "'"
rows = [f"({lit(i)}, {lit(w)}, null, 'digits')" for i, w in v["digits"]]
rows += [f"({lit(i)}, {lit(w)}, null, 'query')" for i, w in v["query"]]
rows += [f"({lit(st)}, {lit(str(m).lower())}, {lit(ty)}, 'match')" for st, ty, m in v["matches"]]
sys.stdout.write(", ".join(rows))
