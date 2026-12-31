/** Paul A2 (27 Dec night): the Apple path signs out and reads only the account being deleted. */
import { deleteWithApple, deleteWithFallback, type AppleDeletionDeps } from "../lib/appleDeletion";
const A = { userId: "A", accessToken: "tA" };
function deps(answer: { status: number; body: unknown } | null, main = A) {
  const signedOut: string[] = [], reads: string[] = [];
  const d: AppleDeletionDeps = {
    mainSession: async () => main,
    post: async (path) => (path.endsWith("/intent") ? { status: 200, body: { intent: "i" } } : answer),
    nonce: async () => ({ raw: "r", hashed: "h" }),
    appleSheet: async () => ({ identityToken: "idt", authorizationCode: "c" }),
    freshSignIn: async () => ({ ...A, accessToken: "fresh", signOut: async () => {} }),
    closedNow: async (subject) => { reads.push(subject); return true; },
    signOutEverywhere: async (subject) => { signedOut.push(subject); return "done"; },
  };
  return { d, signedOut, reads };
}
it("closed: the sign-out names the original account", async () => {
  const x = deps({ status: 200, body: { closed: true, revocation: "done" } });
  await expect(deleteWithApple(x.d)).resolves.toMatchObject({ kind: "closed" });
  expect(x.signedOut).toEqual(["A"]);
});
it("lost answer: the state is read for the original account only", async () => {
  const x = deps(null);
  await expect(deleteWithApple(x.d)).resolves.toMatchObject({ kind: "closed", revocation: "failed" });
  expect(x.reads).toEqual(["A"]);
  expect(x.signedOut).toEqual(["A"]);
});
it("fallback with another account signed in: nothing is sent", async () => {
  const x = deps({ status: 200, body: { closed: true } }, { userId: "B", accessToken: "tB" });
  const post = jest.spyOn(x.d, "post");
  await expect(deleteWithFallback(x.d, "i", "A")).resolves.toEqual({ kind: "account_mismatch" });
  expect(post).not.toHaveBeenCalled();
  expect(x.signedOut).toEqual([]);
});
