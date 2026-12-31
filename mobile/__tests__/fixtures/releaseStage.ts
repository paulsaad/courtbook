/**
 * The release stage of THIS tree, read from the tree (15 Dec, numbered-stage qualification, #486/#487).
 * 0.9.0 is reviewed in two exact states (docs/release/090/release-contract-090.json):
 *   drafts   = the 14 reviewed files in supabase/drafts, requirements stage.numbered false, stage.drafts = the drafts;
 *   numbered = the same 14 files moved byte for byte to supabase/migrations/0136–0149 (promote_090.sh +
 *              number-stage.mjs), no reviewed draft left, stage.numbered true, stage.drafts = the migrations.
 * Anything in between (flag flipped with drafts present, files moved without the flag, some moved, wrong bytes) is NOT
 * a release state: realStage() throws, so every test that uses it fails on a mixed tree.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";

export const REPO = path.join(__dirname, "..", "..", "..");
const sha256 = (p: string) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

type Row = { draft: string; migration: string; sha256: string };
export type ReleaseStage = {
  state: "drafts" | "numbered";
  req: any;                                  // the tree's mobile/release/requirements.json
  rows: Row[];                               // the reviewed table, in order
  path: (draft: string) => string;           // where the reviewed file named by its DRAFT path lives in this tree
};

export function realStage(repo: string = REPO): ReleaseStage {
  const req = JSON.parse(fs.readFileSync(path.join(repo, "mobile/release/requirements.json"), "utf8"));
  const st = req.backend.stage, rows: Row[] = st.reviewed.files;
  const present = (p: string) => fs.existsSync(path.join(repo, p));
  const draftsLeft = rows.filter((r) => present(r.draft)).length, moved = rows.filter((r) => present(r.migration)).length;
  let state: ReleaseStage["state"];
  if (st.numbered === false && draftsLeft === rows.length && moved === 0 && JSON.stringify(st.drafts) === JSON.stringify(rows.map((r) => r.draft))) state = "drafts";
  else if (st.numbered === true && draftsLeft === 0 && moved === rows.length && JSON.stringify(st.drafts) === JSON.stringify(rows.map((r) => r.migration))) state = "numbered";
  else throw new Error(`mixed release state: numbered=${JSON.stringify(st.numbered)}, ${draftsLeft} reviewed drafts and ${moved} numbered files present`);
  // above the numbered base (0135) the migrations folder holds exactly the reviewed migrations (numbered) or nothing
  // (drafts): an extra, renamed or unreviewed file is not a release state either
  const base = String(req.backend.minMigration ?? "0135");
  const above = fs.readdirSync(path.join(repo, "supabase/migrations")).filter((f) => f.endsWith(".sql") && f.slice(0, 4) > base).map((f) => `supabase/migrations/${f}`).sort();
  const want = state === "drafts" ? [] : rows.map((r) => r.migration).sort();
  if (JSON.stringify(above) !== JSON.stringify(want)) throw new Error(`migrations above ${base} are not the reviewed ${state} set: ${above.filter((f) => !want.includes(f)).join(", ") || "(missing files)"}`);
  for (const r of rows) {
    const p = state === "drafts" ? r.draft : r.migration;
    if (sha256(path.join(repo, p)) !== r.sha256) throw new Error(`${p} is not the reviewed file`);
  }
  const byDraft = new Map(rows.map((r) => [r.draft, r.migration]));
  return { state, req, rows, path: (d) => (state === "drafts" ? d : byDraft.get(d) ?? d) };
}
