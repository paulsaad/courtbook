import { afterEach, describe, expect, it } from "vitest";
import { GET, M1_STAGE } from "./route";

describe("/api/health/m1 (the restrict preflight reads it from the website serving traffic)", () => {
  afterEach(() => { delete process.env.VERCEL_GIT_COMMIT_SHA; });
  it("says switched, with the deployed commit, never cached", async () => {
    process.env.VERCEL_GIT_COMMIT_SHA = "a".repeat(40);
    const r = await GET();
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ m1: "switched", commit: "a".repeat(40) });
    expect(M1_STAGE).toBe("switched");
  });
  it("an unset or malformed commit is reported as null (the preflight then refuses)", async () => {
    expect((await (await GET()).json()).commit).toBeNull();
    process.env.VERCEL_GIT_COMMIT_SHA = "not-a-sha";
    expect((await (await GET()).json()).commit).toBeNull();
  });
});
