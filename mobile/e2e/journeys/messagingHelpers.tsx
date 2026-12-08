/** Shared by the messaging journeys (each file runs alone, with a fresh app module state, so no test depends on another). */
import { act, fireEvent, screen } from "@testing-library/react-native";
import Chat from "../../app/chat/[id]";
import { jwt, realFetch, signIn } from "./localSupabase";
import { dbRows, show, texts } from "./fixtures";
import { createClient } from "@supabase/supabase-js";

export const GC = "90000000-0000-4000-8000-0000000000c1", GC2 = "90000000-0000-4000-8000-0000000000c2";
export type Msg = { id: string; profile_id: string; body: string; deleted_at: string | null };
export const msgs = (game: string) => dbRows<Msg>(`match_messages?match_id=eq.${game}&select=id,profile_id,body,deleted_at&order=seq.asc`);
const env = () => (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
/** Another phone of `who`: its own client and token (no shared state with the app under test). */
export const device = (who: string) => createClient(env().API_URL, jwt({ role: "anon" }), { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: realFetch, headers: { Authorization: `Bearer ${jwt({ sub: who, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })}` } } });
export const counts = async (who: string) => { const { data, error } = await device(who).rpc("unread_notice_counts"); if (error) throw error; return (Array.isArray(data) ? data[0] : data) as { notices: number; messages: number }; };
export const say = async (who: string, game: string, body: string) => { const id = crypto.randomUUID(); const { error } = await device(who).from("match_messages").insert({ id, match_id: game, profile_id: who, body }); if (error) throw error; return id; };
export const openChat = async (who: string, game: string) => { signIn(who); return show(<Chat />, { id: game }); };
/** Typing, then letting React apply it (this renderer commits state asynchronously). */
export const type = async (text: string) => { await fireEvent.changeText(screen.getByTestId("chat-input"), text); await act(async () => { await Promise.resolve(); }); };

/** Waits for a text; on timeout the error carries what WAS on screen (failure evidence). */
export async function seeText(t: string, ms = 20000) {
  try { return await screen.findByText(t, {}, { timeout: ms }); }
  catch { throw new Error(`"${t}" not shown within ${ms} ms; screen: ${texts().slice(0, 30).join(" | ")}`); }
}
