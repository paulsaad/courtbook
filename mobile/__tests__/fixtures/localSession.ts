/**
 * 28 Dec: lib/localSession for screen tests whose session is modelled by the mocked supabase.auth.getSession. The local
 * removal is by owner, as on a device: it removes the stored session only while it is `id`'s (then the session reads
 * empty), and reports "other" / "absent" otherwise. `localSessionCalls` records every removal request.
 */
export const localSessionCalls: string[] = [];
export function localSessionMock() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { supabase } = jest.requireMock("../../lib/supabase") as { supabase: { auth: Record<string, any> } };
  const forgetLocal = jest.fn(async (id: string) => {
    localSessionCalls.push(id);
    const r = await supabase.auth.getSession();
    const s = r?.data?.session as { user?: { id?: string } } | null | undefined;
    if (!s) return "absent";
    if (s.user?.id !== id) return "other";
    (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: null }, error: null });
    return "removed";
  });
  return {
    forgetLocalSession: forgetLocal,
    onLocalSessionRemoved: () => () => {},
    deletionAuth: {
      getSession: (...a: unknown[]) => supabase.auth.getSession(...a),
      getUser: (...a: unknown[]) => supabase.auth.getUser?.(...a),
      admin: { signOut: (...a: unknown[]) => supabase.auth.admin?.signOut?.(...a) },
      signOut: (...a: unknown[]) => supabase.auth.signOut(...a),
      forgetLocal,
    },
  };
}
