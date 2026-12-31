#!/usr/bin/env python3
"""M3 (26 Dec): the merged Android release manifest must not request a permission the app blocks.
   manifest-permissions.py <merged AndroidManifest.xml> <mobile/app.json>
Blocked = app.json expo.android.blockedPermissions + the advertising ID (com.google.android.gms.permission.AD_ID).
Prints every requested permission (evidence); exit 1 if any blocked one is requested. uses-permission-sdk-23 counts."""
import json, sys, xml.etree.ElementTree as ET
A = "{http://schemas.android.com/apk/res/android}"; T = "{http://schemas.android.com/tools}"
man, app = sys.argv[1], sys.argv[2]
blocked = set(json.load(open(app))["expo"]["android"].get("blockedPermissions") or []) | {"com.google.android.gms.permission.AD_ID"}
root = ET.parse(man).getroot()
used = sorted({e.get(A + "name") for e in root if e.tag in ("uses-permission", "uses-permission-sdk-23")
               and e.get(T + "node") != "remove" and e.get(A + "name")})
print(f"requested permissions ({len(used)}):"); [print("  " + u) for u in used]
bad = [u for u in used if u in blocked]
if bad:
    print("::error::the release manifest requests blocked permissions: " + ", ".join(bad)); sys.exit(1)
print(f"none of the {len(blocked)} blocked permissions is requested")
