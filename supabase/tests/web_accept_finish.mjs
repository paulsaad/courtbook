// The end of the staging website acceptance run (staging_web_accept.mjs): clean-up and its verification.
// Review of #183 (2 Dec): the clean-up must run whatever happens to the checks around it. Order, each step isolated:
//   1. retain the ids of every record this run made (so the check after clean-up does not depend on parent rows it has
//      just deleted) and count them (Z0, the control: the count must see this run's records);
//   2. clean up: ALWAYS attempted, even if step 1 threw;
//   3. count again (Z1: nothing left) and the extra checks (payment mode restored, switches off).
// A failure in any step is recorded as a failed check, never thrown, so the next step still runs.
// Checked without a database by web_accept_finish.test.mjs (CI: ci-suites.txt).
export function finishRun({ retain, count, cleanup, need, extra, record, nonzero }) {
  let kept = null, before = null, preErr = null;
  try { kept = retain(); before = count(kept); } catch (e) { preErr = e; }
  let cleanErr = null;
  try { cleanup(); } catch (e) { cleanErr = e; }
  record("Z0", `control: before clean-up the count sees this run's records (${need.join(", ")})`,
    !preErr && need.every((k) => (before?.[k] ?? 0) > 0), preErr ? `count before clean-up failed: ${preErr.message}` : nonzero(before));
  record("Zc", "clean-up ran to the end (attempted whatever happened before it)", !cleanErr, cleanErr ? cleanErr.message : "");
  let after = null, postErr = null, extraOk = false, extraWhy = "";
  try { after = count(kept ?? {}); } catch (e) { postErr = e; }
  try { [extraOk, extraWhy] = extra(); } catch (e) { extraWhy = `extra checks failed: ${e.message}`; }
  record("Z1", "clean-up: nothing this run made is left (by the ids kept before clean-up and by this run's accounts: accounts, profiles, clubs, courts, prices, staff, bookings, payments, games, players, messages, reports, moderation log, suspensions, notifications, deletion records); payment mode restored; switches off",
    !postErr && after && Object.values(after).every((n) => n === 0) && extraOk,
    postErr ? `count after clean-up failed: ${postErr.message}` : `left: ${nonzero(after)}${extraOk ? "" : `; ${extraWhy}`}`);
  return { before, after, cleaned: !cleanErr };
}
