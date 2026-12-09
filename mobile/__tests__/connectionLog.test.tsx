import { render, screen } from "@testing-library/react-native";
jest.mock("../lib/connectivityLive", () => ({ connectivity: { diagnostics: () => ({ shownOnline: true, strictOnline: true, serverAnswers: 0, serverFailures: 0, lastServerAnswerAt: null, events: [] }) } }));
import { ConnectionLog, describeEvent } from "../components/ConnectionLog";

it("reads plainly, newest first", async () => {
  const now = 100_000;
  const read = () => ({ shownOnline: false, strictOnline: false, serverAnswers: 3, serverFailures: 1, lastServerAnswerAt: 95_000,
    events: [{ at: 90_000, ev: "report" as const, connected: true, reachable: false }, { at: 91_000, ev: "shown" as const, online: false }] });
  await render(<ConnectionLog read={read} now={() => now} />);
  expect(screen.getByText("Shown OFFLINE · safeguards offline · server answers 3 (last 5 s ago) · no answer 1")).toBeTruthy();
  const lines = screen.getAllByText(/s ago:/).map((n) => n.props.children);
  expect(lines).toEqual(["9 s ago: shown OFFLINE", "10 s ago: phone says connected yes, server reachable no"]);
  expect(describeEvent({ at: 0, ev: "server-recovered" }, 2000)).toBe("2 s ago: our server answered, so shown online again");
});
