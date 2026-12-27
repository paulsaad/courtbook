/**
 * Main correction 1 (27 Dec night): deletion calls are sent with the account's own bearer token
 * (lib/accountClosing.ts bearerRpc), so a mocked `supabase.rpc` must behave like supabase-js's builder: what it returns
 * has `setHeader`. This jest.fn keeps the usual mock API (mockImplementation, mockResolvedValue…) and wraps every value
 * so it has `setHeader`; `bearers` records the tokens the calls were sent with.
 */
export const bearers: string[] = [];
const withHeader = (v: unknown) => {
  const p = Promise.resolve(v);
  return Object.assign(p, { setHeader: (_k: string, val: string) => { bearers.push(val.replace(/^Bearer /, "")); return p; } });
};
export function builderRpc(): jest.Mock {
  const f = jest.fn();
  const wrap = (impl: (...a: unknown[]) => unknown) => (...a: unknown[]) => withHeader(impl(...a));
  const mi = f.mockImplementation.bind(f), mio = f.mockImplementationOnce.bind(f);
  f.mockImplementation = ((impl: (...a: unknown[]) => unknown) => mi(wrap(impl))) as typeof f.mockImplementation;
  f.mockImplementationOnce = ((impl: (...a: unknown[]) => unknown) => mio(wrap(impl))) as typeof f.mockImplementationOnce;
  f.mockResolvedValue = ((v: unknown) => mi(() => withHeader(v))) as typeof f.mockResolvedValue;
  f.mockResolvedValueOnce = ((v: unknown) => mio(() => withHeader(v))) as typeof f.mockResolvedValueOnce;
  f.mockReturnValue = ((v: unknown) => mi(() => withHeader(v))) as typeof f.mockReturnValue;
  f.mockReturnValueOnce = ((v: unknown) => mio(() => withHeader(v))) as typeof f.mockReturnValueOnce;
  const mr = f.mockReset.bind(f);
  f.mockReset = (() => { mr(); return f; }) as typeof f.mockReset;
  return f;
}
