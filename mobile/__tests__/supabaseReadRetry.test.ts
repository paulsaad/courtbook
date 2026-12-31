/** WS9 (8 Dec): one retry layer for reads (React Query's). The client library's own GET retries are off; see lib/supabase.ts. */
const mockCreate = jest.fn((..._a: unknown[]) => ({ auth: { startAutoRefresh: jest.fn(), stopAutoRefresh: jest.fn() } }));
jest.mock("@supabase/supabase-js", () => ({ createClient: (...a: unknown[]) => mockCreate(...a) }));

test("the Supabase client is created with its own read retries off", () => {
  const saved = { u: process.env.EXPO_PUBLIC_SUPABASE_URL, k: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY };
  process.env.EXPO_PUBLIC_SUPABASE_URL = "https://abcdefghijklmnopqrst.supabase.co";
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = "placeholder-anon-key";
  try { jest.isolateModules(() => { require("../lib/supabase"); }); }
  finally {
    if (saved.u === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL; else process.env.EXPO_PUBLIC_SUPABASE_URL = saved.u;
    if (saved.k === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY; else process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = saved.k;
  }
  expect(mockCreate).toHaveBeenCalledTimes(1);
  const options = mockCreate.mock.calls[0][2] as { db?: { retry?: boolean } };
  expect(options.db?.retry).toBe(false);
});
