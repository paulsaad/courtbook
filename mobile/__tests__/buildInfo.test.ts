import { describeBuild } from "../lib/buildInfo";

const base = {
  appVersion: "0.2.0", buildNumber: "7", runtimeVersion: "0.2.0", channel: "preview",
  updateId: null, isEmbeddedLaunch: true, isEmergencyLaunch: false, createdAt: null, updatesEnabled: true,
};

describe("describeBuild", () => {
  it("says built-in code when no update has been applied", () => {
    expect(describeBuild(base)).toContainEqual({ label: "Code", value: "Built-in" });
  });

  it("shows the update ID and publish time once an update is running", () => {
    const rows = describeBuild({ ...base, isEmbeddedLaunch: false, updateId: "0f3c9a1e-1111-2222-3333-444455556666", createdAt: new Date("2026-11-14T09:05:00Z") });
    expect(rows).toContainEqual({ label: "Update", value: "0f3c9a1e-1111-2222-3333-444455556666" });
    expect(rows).toContainEqual({ label: "Published", value: "2026-11-14 09:05 UTC" });
  });

  it("a corrective update is told apart from the built-in 0.7.0 code at a glance: Code 'Update' and its commit (review 5 Dec)", () => {
    const upd = { ...base, appVersion: "0.7.0", buildNumber: "2", runtimeVersion: "0.7.0", channel: "staging", isEmbeddedLaunch: false,
      updateId: "0f3c9a1e-1111-2222-3333-444455556666", createdAt: new Date("2026-12-06T09:05:00Z"), sourceCommit: "37d1f73b8f00aa" };
    const rows = describeBuild(upd);
    expect(rows).toContainEqual({ label: "Code", value: "Update" });
    expect(rows).toContainEqual({ label: "Commit", value: "37d1f73b" });
    expect(rows).not.toContainEqual({ label: "Code", value: "Built-in" });
    const builtIn = describeBuild({ ...upd, isEmbeddedLaunch: true, updateId: null, sourceCommit: null });
    expect(builtIn).toContainEqual({ label: "Code", value: "Built-in" });
    expect(builtIn.find((r) => r.label === "Commit")).toBeUndefined();
    // the same version and build number on both: only Code/Update/Commit tell them apart
    expect(rows.find((r) => r.label === "Version")).toEqual(builtIn.find((r) => r.label === "Version"));
  });
  it("a commit that isn't a commit hash is not shown", () => {
    const rows = describeBuild({ ...base, isEmbeddedLaunch: false, updateId: "u", sourceCommit: "$GITHUB_SHA" });
    expect(rows.find((r) => r.label === "Commit")).toBeUndefined();
  });

  it("says so when an update failed and the phone fell back to built-in code", () => {
    const rows = describeBuild({ ...base, isEmbeddedLaunch: true, isEmergencyLaunch: true });
    expect(rows).toContainEqual({ label: "Code", value: "Built-in (an update failed to start)" });
  });

  it("shows runtime and channel, the two things an update must match", () => {
    const rows = describeBuild(base);
    expect(rows).toContainEqual({ label: "Runtime", value: "0.2.0" });
    expect(rows).toContainEqual({ label: "Channel", value: "preview" });
  });
});
