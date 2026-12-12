/** Draft 0149, the player's side: nothing is assumed accepted; answers are tied to the account that asked. */
import { accept, decline, decisionText, fetchProposals, proposalFor, type Proposal, type Rpc } from "../lib/reschedule";

const rpcOf = (data: unknown, error: unknown = null): Rpc => () => Promise.resolve({ data, error: error as never });
const P = (over: Partial<Proposal>): Proposal => ({ proposal_id: "p", booking_id: "b", club_name: "C", status: "open", from_court: "1", from_start: "2026-12-12T16:00:00Z", from_end: "2026-12-12T17:00:00Z",
  to_court: "1", to_start: "2026-12-12T18:00:00Z", to_end: "2026-12-12T19:00:00Z", price: 40, current_price: 40, expires_at: "2026-12-12T15:00:00Z", failure: null, ...over });

describe("accept / decline", () => {
  it("only an explicit accepted is accepted; errors, throws and odd shapes are unknown", async () => {
    expect(await accept(rpcOf({ status: "accepted" }), "p")).toEqual({ kind: "accepted" });
    expect(await accept(rpcOf({ status: "failed", reason: "slot_taken" }), "p")).toEqual({ kind: "failed", reason: "slot_taken" });
    expect(await accept(rpcOf({ status: "expired" }), "p")).toEqual({ kind: "expired" });
    expect(await accept(rpcOf(null, { message: "not_found" }), "p")).toEqual({ kind: "unknown" });
    expect(await accept(rpcOf("accepted"), "p")).toEqual({ kind: "unknown" });
    expect(await accept(() => Promise.reject(new TypeError("Network request failed")), "p")).toEqual({ kind: "unknown" });
    expect(await decline(rpcOf("declined"), "p")).toEqual({ kind: "declined" });
    expect(await decline(rpcOf("withdrawn"), "p")).toEqual({ kind: "unknown" });
  });
  it("words: the booking stays as it was unless accepted; unknown never claims success", () => {
    expect(decisionText({ kind: "failed", reason: "slot_taken" })).toMatch(/stays as it was/);
    expect(decisionText({ kind: "unknown" })).not.toMatch(/Done/);
  });
});

describe("reads", () => {
  it("the answer carries the account that asked; a missing function is unavailable, not an error", async () => {
    expect(await fetchProposals(rpcOf([P({})]), "u1")).toMatchObject({ kind: "ok", owner: "u1" });
    expect(await fetchProposals(rpcOf(null, { code: "PGRST202", message: "Could not find the function public.my_reschedule_proposals" }), "u1")).toEqual({ kind: "unavailable" });
    expect(await fetchProposals(rpcOf({}), "u1")).toEqual({ kind: "error" });
  });
  it("the open proposal for the booking wins over decided ones", () => {
    expect(proposalFor([P({ status: "declined", proposal_id: "a" }), P({ status: "open", proposal_id: "b" })], "b")?.proposal_id).toBe("b");
    expect(proposalFor([P({ booking_id: "x" })], "b")).toBeNull();
  });
});
