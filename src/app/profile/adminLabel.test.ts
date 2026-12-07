// D9: the player's Profile links admins to "Admin dashboard" (was "Admin: clubs & payments"), for admins only.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("Profile's admin link", () => {
  it("says Admin dashboard, only under the admin check", () => {
    const src = readFileSync("src/app/profile/ProfileForm.tsx", "utf8");
    expect(src).toContain('{manage.isAdmin && row("Admin dashboard", "/admin")}');
    expect(src).not.toContain("Admin: clubs & payments");
  });
});
