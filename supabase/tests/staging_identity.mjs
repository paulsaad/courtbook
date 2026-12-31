// Which commit the staging website really is (used by staging_deployed_accept.mjs). gh(path) reads the GitHub API for
// this repository; poll is how long to wait for Vercel's final answer on the commit.
//   staging-web at the expected commit; Vercel's courtbook-staging status on it final, "success" and "Deployment has
//   completed" (a skip by the ignore rule is reported as success with "Canceled by Ignored Build Step": refused).
export async function stagingIdentity(sha, gh, { polls = 80, waitMs = 15000 } = {}) {
  const head = (await gh("branches/staging-web"))?.commit?.sha;
  let st;
  for (let i = 0; i < polls; i++) {
    const all = await gh(`commits/${sha}/statuses?per_page=100`);
    st = (Array.isArray(all) ? all : []).filter((s) => s.context === "Vercel – courtbook-staging")[0];   // newest first
    if (st && st.state !== "pending") break;
    if (i < polls - 1) await new Promise((r) => setTimeout(r, waitMs));
  }
  return {
    headOk: head === sha, head,
    builtOk: st?.state === "success" && /Deployment has completed/.test(st?.description ?? ""),
    built: `${st?.state ?? "no status"} — ${st?.description ?? ""}`,
  };
}
