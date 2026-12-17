// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import HowItWorks from "./HowItWorks";
import ClubPhoto from "./ClubPhoto";
afterEach(cleanup);

describe("WS2: How MatchSlot works (signed-out Home)", () => {
  it("three steps, in order, as a list with a heading; Run a club? links to the club page (16 Dec)", () => {
    render(<HowItWorks payAtClub />);
    expect(screen.getByRole("heading", { name: "How MatchSlot works" })).toBeTruthy();
    const steps = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(steps).toHaveLength(3);
    expect(steps[0]).toMatch(/^Step 1: Find/); expect(steps[1]).toMatch(/^Step 2: Book/); expect(steps[2]).toMatch(/^Step 3: Play/);
    expect(screen.getByRole("link", { name: "MatchSlot for clubs" }).getAttribute("href")).toBe("/for-clubs");
  });
  it("while no real online payment is ready it says pay at the club, and never offers online payment", () => {
    render(<HowItWorks payAtClub />);
    const t = screen.getByTestId("home-how").textContent ?? "";
    expect(t).toMatch(/You pay at the club; nothing is paid through MatchSlot/);
    expect(t).not.toMatch(/online|card|fee/i);
  });
  it("with a real provider ready it makes no pay-at-the-club promise", () => {
    render(<HowItWorks payAtClub={false} />);
    expect(screen.getByTestId("home-how").textContent).not.toMatch(/pay at the club/i);
  });
  it("is shown to signed-out visitors only (the signed-in Home keeps the next booking there)", () => {
    const page = readFileSync("src/app/page.tsx", "utf8");
    const out = page.slice(page.indexOf("if (!user)"), page.indexOf("const [{ data: matches }"));
    expect(out).toMatch(/next=\{<HowItWorks payAtClub=\{!realOnlinePaymentReady\(\)\} \/>\}/);
    expect(page.slice(page.indexOf("const [{ data: matches }")).includes("HowItWorks")).toBe(false);
  });
});

describe("WS3: a club photo that fails to load", () => {
  it("is replaced by a tinted panel with the club's initials that still names the photo", () => {
    render(<ClubPhoto src="/missing.webp" alt="Batroun Padel & Tennis Club, main photo" clubName="Batroun Padel & Tennis Club" className="aspect-[16/10] w-full" width={800} height={500} />);
    fireEvent.error(screen.getByRole("img"));
    const ph = screen.getByTestId("club-photo-missing");
    expect(ph.getAttribute("role")).toBe("img");
    expect(ph.getAttribute("aria-label")).toBe("Batroun Padel & Tennis Club, main photo (photo unavailable)");
    expect(ph.className).toMatch(/aspect-\[16\/10\]/);   // same box: no layout shift
    expect(ph.textContent).toBe("BP");
  });
  it("an Arabic club name gives Arabic initials", () => {
    render(<ClubPhoto src="/x.webp" alt="photo" clubName="مركز الميناء للتنس" className="" width={1} height={1} />);
    fireEvent.error(screen.getByRole("img"));
    expect(screen.getByTestId("club-photo-missing").textContent).toBe("ما");
  });
  it("a picture that loads is a plain img with its alternative text", () => {
    render(<ClubPhoto src="/ok.webp" alt="Court 1" clubName="X" className="c" width={1} height={1} />);
    expect(screen.getByRole("img").tagName).toBe("IMG");
    expect(screen.queryByTestId("club-photo-missing")).toBeNull();
  });
});
