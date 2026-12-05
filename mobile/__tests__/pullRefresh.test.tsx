/**
 * iPhone 11 (5 Dec): spinners kept appearing on opening the app and on every tab switch. Cause: RefreshControl was
 * given React Query's isRefetching, true for every background read (screen shown again, foreground, reconnect, polls).
 * Now the spinner shows for the person's own pull only; background reads keep the content on screen, silently.
 */
import { act, render, renderHook, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { RefreshControl, ScrollView, Text } from "react-native";
import fs from "node:fs";
import path from "node:path";
import { usePullRefresh } from "../lib/pullRefresh";

function deferred<T>() { let resolve!: (v: T) => void, reject!: (e: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }

describe("usePullRefresh", () => {
  it("refreshing only from a pull until every read it started has settled (answered or failed)", async () => {
    const a = deferred<void>(), b = deferred<void>();
    const fn = jest.fn(() => [a.promise, b.promise]);
    const { result } = await renderHook(() => usePullRefresh(fn));
    expect(result.current.refreshing).toBe(false);
    await act(async () => { result.current.onRefresh(); });
    expect(result.current.refreshing).toBe(true);
    await act(async () => { a.resolve(); });
    expect(result.current.refreshing).toBe(true);
    await act(async () => { b.reject(new Error("network")); });
    expect(result.current.refreshing).toBe(false);
  });
  it("a second pull while one runs starts nothing new", async () => {
    const a = deferred<void>();
    const fn = jest.fn(() => a.promise);
    const { result } = await renderHook(() => usePullRefresh(fn));
    await act(async () => { result.current.onRefresh(); result.current.onRefresh(); });
    expect(fn).toHaveBeenCalledTimes(1);
    await act(async () => { a.resolve(); });
  });
});

// A screen with data on show while React Query refreshes it in the background (what happens on every tab switch).
function Screen() {
  const q = useQuery({ queryKey: ["x"], staleTime: 0, queryFn: () => gate.promise.then(() => "fresh") });
  const pull = usePullRefresh(() => q.refetch());
  return (
    <ScrollView testID="scroll" refreshControl={<RefreshControl {...pull} testID="rc" />}>
      <Text>{q.data ?? "none"}</Text>
      <Text testID="bg">{q.isRefetching ? "background read" : "idle"}</Text>
    </ScrollView>
  );
}
let gate = deferred<void>();

it("a background read keeps the content and shows no spinner; a pull shows it", async () => {
  gate = deferred<void>();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(["x"], "cached", { updatedAt: Date.now() - 60_000 });
  await render(<QueryClientProvider client={qc}><Screen /></QueryClientProvider>);
  expect(screen.getByText("cached")).toBeTruthy();
  expect(screen.getByTestId("bg").props.children).toBe("background read");   // the screen refreshes itself on show
  const rc = () => screen.getByTestId("scroll").props.refreshControl.props;
  expect(rc().refreshing).toBe(false);                                         // before: true, so iOS drew the spinner
  await act(async () => { gate.resolve(); });
  expect(await screen.findByText("fresh")).toBeTruthy();
  gate = deferred<void>();
  await act(async () => { rc().onRefresh(); });
  expect(rc().refreshing).toBe(true);
  await act(async () => { gate.resolve(); });
  await waitFor(() => expect(rc().refreshing).toBe(false));
});

it("no screen passes a background flag (isRefetching / isFetching) to RefreshControl", () => {
  const roots = ["app", "components"].map((d) => path.join(__dirname, "..", d));
  const files: string[] = [];
  const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.tsx?$/.test(e.name)) files.push(p); } };
  roots.forEach(walk);
  const bad = files.flatMap((f) => fs.readFileSync(f, "utf8").split("\n").filter((l) => /<RefreshControl[^>]*refreshing=\{[^}]*is(Re)?[Ff]etching/.test(l)).map((l) => `${path.relative(path.join(__dirname, ".."), f)}: ${l.trim().slice(0, 100)}`));
  expect(bad).toEqual([]);
  const uses = files.filter((f) => fs.readFileSync(f, "utf8").includes("<RefreshControl"));
  for (const f of uses) expect(fs.readFileSync(f, "utf8")).toMatch(/usePullRefresh|GameDetailView|refreshing=\{refreshing\}/);
});
