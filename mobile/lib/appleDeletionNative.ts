import { Platform } from "react-native";
import { withAppleClient } from "./appleClient";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import { createClient } from "@supabase/supabase-js";
import { supabase, supabaseOrigin } from "./supabase";
import { serverVariant } from "./appIdentity";
import type { Variant } from "./variant";
import type { AppleDeletionDeps, Session } from "./appleDeletion";
import { bearerRpc, ownDeletion, signOutAccount } from "./accountClosing";
import { deletionAuth } from "./localSession";
import { API_ORIGIN } from "./apiOrigins";

/**
 * E1 (draft, OFF): the real dependencies of lib/appleDeletion.ts. Used only when EXPO_PUBLIC_APPLE_DELETION=1 on iOS
 * (appleDeletionOn); no distributed build sets it. The website server is fixed per installed app (never read from
 * configuration), like the payment server: the staging app talks only to the staging website, the live app only to
 * the live one.
 */
export const DELETION_SERVER: Readonly<Record<Variant, string>> = API_ORIGIN;   // lib/apiOrigins.ts, the one place

const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

/** A Supabase client that keeps its session in memory only and never touches the app's own stored session. */
export function ephemeralClient() {
  return createClient(supabaseOrigin, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storage: undefined },
  });
}

export function nativeAppleDeletionDeps(): AppleDeletionDeps | null {
  if (Platform.OS !== "ios" || !serverVariant) return null;
  const server = DELETION_SERVER[serverVariant];
  return {
    mainSession: async (): Promise<Session | null> => {
      const { data } = await supabase.auth.getSession();
      const s = data.session;
      return s?.user?.id && s.access_token ? { userId: s.user.id, accessToken: s.access_token } : null;
    },
    post: async (path, token, body) => {
      try {
        const r = await fetch(`${server}${path}`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: body ? JSON.stringify(path.endsWith("/intent") ? body : withAppleClient(body)) : undefined,
        });
        let json: unknown = null;
        try { json = await r.json(); } catch { /* not JSON */ }
        return { status: r.status, body: json };
      } catch {
        return null;
      }
    },
    nonce: async () => {
      const raw = Crypto.randomUUID() + Crypto.randomUUID();
      return { raw, hashed: await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw) };
    },
    appleSheet: async (hashedNonce) => {
      try {
        const c = await AppleAuthentication.signInAsync({ requestedScopes: [], nonce: hashedNonce });
        return c.identityToken && c.authorizationCode ? { identityToken: c.identityToken, authorizationCode: c.authorizationCode } : "unavailable";
      } catch (e) {
        return (e as { code?: string }).code === "ERR_REQUEST_CANCELED" ? "cancelled" : "unavailable";
      }
    },
    freshSignIn: async (identityToken, rawNonce) => {
      const c = ephemeralClient();
      const { data, error } = await c.auth.signInWithIdToken({ provider: "apple", token: identityToken, nonce: rawNonce });
      if (error || !data.session?.user?.id) return null;
      return {
        userId: data.session.user.id,
        accessToken: data.session.access_token,
        signOut: async () => { await c.auth.signOut({ scope: "local" }); },
      };
    },
    // Paul A2: read as the deleted account only (session checked before and after the read)
    closedNow: async (subject) => {
      const r = await ownDeletion(bearerRpc((fn, a) => supabase.rpc(fn, a)), supabase.auth, subject);
      return r.ok ? r.data?.closed === true : null;
    },
    // follow-up 27 Nov (as accountClosing): signOut({ scope: "global" }) can report success without revoking anything,
    // so the revocation is confirmed by the server (revokeAllSessions); this phone is signed out in every case
    // Paul A2: only the deleted account is signed out (accountClosing.signOutAccount)
    signOutEverywhere: (subject) => signOutAccount(deletionAuth, subject),
  };
}
