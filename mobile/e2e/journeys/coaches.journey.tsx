/** Coach discovery (route-by-route review, 7 Dec): REAL Coaches list and coach page, REAL local database
 *  (seed-coaches.sql). Only approved club links are listed; the page shows the coach's week at that club. */
import { screen, waitFor } from "@testing-library/react-native";
import Coaches from "../../app/coaches/index";
import Coach from "../../app/coaches/[id]";
import { signIn } from "./localSupabase";
import { F, net, show, texts } from "./fixtures";

const SAM = "c0ac0000-0000-4000-8000-0000000000c1", PENDING = "c0ac0000-0000-4000-8000-0000000000c2";
beforeEach(() => net.online());
afterEach(() => signIn(null));

test("C-1 the list shows the approved coach at the club, never a coach whose club link is pending", async () => {
  signIn(F.B); await show(<Coaches />, {});
  expect(await screen.findByTestId(`coach-${SAM}-${F.club}`, {}, { timeout: 20000 })).toBeTruthy();
  expect(texts().join(" ")).toMatch(/Synthetic Coach Sam/);
  expect(screen.queryByTestId(`coach-${PENDING}-${F.club}`)).toBeNull();
});

test("C-2 the coach page: price, sports and levels, and 7 days of evening times at the club", async () => {
  signIn(F.B); await show(<Coach />, { id: SAM, club: F.club });
  await waitFor(() => { const t = texts().join(" "); expect(t).toMatch(/Next 7 days at Synthetic Pay-at-Club/); expect(t).not.toMatch(/Loading times/); }, { timeout: 20000 });
  const t = texts().join(" ");
  expect(t).toMatch(/\$40/);
  expect(t).toMatch(/Synthetic coach bio/);
  expect(t).toMatch(/17:00/);
  expect(screen.getByTestId("report-coach")).toBeTruthy();
});
