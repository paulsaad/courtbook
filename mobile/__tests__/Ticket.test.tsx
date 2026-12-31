/**
 * The booking ticket, Direction A+ revision 2 (approved by Paul 13 Dec; shared spec §5). Supersedes the 5 Dec band
 * with one red line: emerald stub (weekday, day, month) with two notches, white body with the time, court · club, logo
 * and pills; the booking's own rows below. Kept from the device tests: one time text (never two baseline-aligned
 * texts in a wrapping row, iPhone 14 Nov), wraps at the dash rather than being cut, one full label for screen readers.
 */
import { render, screen } from "@testing-library/react-native";
import { StyleSheet, Text } from "react-native";
import { Ticket, TicketPill, TicketRow, stubFromDate, TICKET_TIME_MAX_SCALE } from "../components/Ticket";
import { SportMark, SPORTS } from "../components/SportMark";
import { color } from "../lib/theme";

it("shows the booking's own payment and cancellation wording", async () => {
  await render(
    <Ticket date="Saturday 14 November" start="18:30" end="20:00">
      <TicketRow label="Payment" value="$30 at the club" note="Nothing was charged in the app" />
      <TicketRow label="Cancellation" value="Free until Sat 12:30" last />
    </Ticket>
  );
  expect(screen.getByText("18:30–20:00")).toBeTruthy();
  expect(screen.getByText("$30 at the club")).toBeTruthy();
  expect(screen.getByText("Nothing was charged in the app")).toBeTruthy();
  expect(screen.getByLabelText("Saturday 14 November, 18:30 to 20:00")).toBeTruthy();
});

it("draws a mark for every sport, and for a sport it does not know", async () => {
  for (const s of [...SPORTS, "curling"]) await render(<SportMark sport={s} />);
});

it("A+ stub: emerald, weekday / day / month, two notches in the page colour", async () => {
  await render(<Ticket date="Saturday 19 December" start="20:00" end="21:30"><Text>Court 1</Text></Ticket>);
  expect(StyleSheet.flatten(screen.getByTestId("ticket-stub", { includeHiddenElements: true }).props.style).backgroundColor).toBe(color.cedar);
  for (const t of ["SAT", "19", "DEC"]) expect(screen.getByText(t, { includeHiddenElements: true })).toBeTruthy();
  expect(StyleSheet.flatten(screen.getByTestId("ticket-notch").props.style).backgroundColor).toBe(color.ground);
  expect(stubFromDate("Monday 14 December")).toEqual({ weekday: "MON", day: "14", month: "DEC" });
  // no red on the ticket any more (amendment 3: red is for badges and the slogan's separators)
  expect(JSON.stringify(screen.toJSON())).not.toContain(color.red);
});

it("place, logo, sport and status pills sit in the body", async () => {
  await render(
    <Ticket date="Saturday 19 December" start="20:00" end="21:30" place="Padel 1 · Cedars Sports Club" logo={<Text>LOGO</Text>}
            sport={{ key: "padel", label: "Padel" }} pills={<TicketPill label="Confirmed" tone="ok" />}>
      <TicketRow label="Club" value="Cedars Sports Club" last />
    </Ticket>
  );
  expect(screen.getByText("Padel 1 · Cedars Sports Club")).toBeTruthy();
  expect(screen.getByTestId("ticket-logo")).toBeTruthy();
  expect(screen.getByText("Padel")).toBeTruthy();
  expect(screen.getByText("Confirmed")).toBeTruthy();
});

it("the time is ONE text in a column of its own: no baseline row of separate times (iPhone, 14 Nov); wraps, never cut", async () => {
  await render(<Ticket date="Saturday 14 November" start="21:30" end="23:00"><TicketRow label="Club" value="Sample Club" last /></Ticket>);
  const col = StyleSheet.flatten(screen.getByTestId("ticket-times").props.style);
  expect(col.flexDirection ?? "column").toBe("column");
  expect(col.alignItems).not.toBe("baseline");
  const t = screen.getByTestId("ticket-time");
  expect(t.props.children).toBe("21:30–23:00");
  expect(t.props.numberOfLines).toBe(2);                 // may break at the dash at large text
  expect(t.props.adjustsFontSizeToFit).toBeUndefined();  // never shrunk into illegibility
  expect(t.props.maxFontSizeMultiplier).toBe(TICKET_TIME_MAX_SCALE);
  expect(StyleSheet.flatten(t.props.style).fontFamily).toBe("Inter_600SemiBold");
});
