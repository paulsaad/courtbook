import { useRef } from "react";
import { useSession } from "./session";

/**
 * The account a screen's typed or loaded content belongs to (session recovery review, 5 Dec). When a session ends,
 * sign-in opens OVER the current screen; if a different account then signs in, that screen must not show or save the
 * first account's name, phone, game draft or feedback. Used as the React key of the screen's content: the same account
 * signing back in keeps its words (the key is unchanged; signed out in between counts as the same owner), another
 * account gets a fresh screen. Returns "none" until someone has signed in.
 */
export function useAccountKey(): string {
  const session = useSession();
  const id = session.status === "signed-in" ? session.session.user.id : null;
  const owner = useRef<string | null>(id);
  if (id && id !== owner.current) owner.current = id;
  return owner.current ?? "none";
}
