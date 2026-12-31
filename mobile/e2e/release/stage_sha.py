"""The commit a stage pins for one migration (e.g. 0130): what the release manifest is verified against."""
import json, sys
stage, mig = sys.argv[1], sys.argv[2]
rows = [x for x in json.load(open("e2e/db/pins.json"))["stages"][stage] if f"/{mig}_" in x["file"] and not x.get("local")]
print(rows[0]["sha"] if rows else "")
