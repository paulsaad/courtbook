"use client";
import { forgetDeskWalkInsOnSignOut, purgeDeskWalkInsNotOwnedBy } from "@/app/staff/[slug]/walkInRequest";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import { NOTICES_READ_EVENT } from "@/lib/noticeRead";
import { NOTICES_CHANGED_EVENT, pollWhileVisible, watchOwnNotices } from "@/lib/liveNotices";
import { IconBell, IconCalendar, IconChat, IconChevronDown, IconCourt, IconHome, IconUser, IconUsers } from "./Icons";
import { countLabel, readNoticeCounts, type NoticeCounts } from "@/lib/noticeCounts";
import { foldedReader } from "@/lib/foldedRead";
import { BarLockup } from "./Brand";
import { initialsOf } from "@/lib/initials";
import { loadMyPhoto } from "@/lib/playerPhoto/myPhoto";
import { photoUrl } from "@/lib/playerPhoto/shared";
import { MY_PHOTO_CHANGED_EVENT, type MyPhotoChange } from "@/lib/playerPhoto/myPhotoEvent";
import { useT } from "@/lib/i18n/I18nProvider";
import type { MessageKey } from "@/lib/i18n/messages";

const HIDDEN = ["/login", "/auth", "/age", "/staff", "/admin", "/pay", "/coach"];
/** Desktop (≥ 1024 px): staff and admin pages have their own bar (WorkNav); sign-in and payment stay focused. */
const DESKTOP_HIDDEN = ["/login", "/auth", "/age", "/staff", "/admin", "/pay"];   // sign-in and the 18+ step stay focused
const under = (path: string, list: string[]) => list.some((h) => path === h || path.startsWith(h + "/"));

/** Phone tabs (decision A, Paul 4 Dec): five when signed in; signed out, the last tab is Sign in. Profile always
 *  opens Profile and carries NO count (Paul, 5 Dec): unread notices show only on the Bell and Messages icons, at the
 *  top of Home on a phone and in the top bar on a desktop, as in the app. */
export const TABS = [
  { href: "/", label: "Home", key: "nav.home" as MessageKey, Icon: IconHome, match: (p: string) => p === "/" || p.startsWith("/coaches") || p.startsWith("/levels") },
  { href: "/courts", label: "Courts", key: "nav.courts" as MessageKey, Icon: IconCourt, match: (p: string) => p.startsWith("/courts") || p.startsWith("/club") },
  { href: "/play", label: "Games", key: "nav.games" as MessageKey, Icon: IconUsers, match: (p: string) => p.startsWith("/play") || p.startsWith("/matches") },
  { href: "/me", label: "Bookings", key: "nav.bookings" as MessageKey, Icon: IconCalendar, match: (p: string) => p === "/me" || p.startsWith("/me/") || p.startsWith("/me?") || p.startsWith("/bookings") },
  { href: "/profile", label: "Profile", key: "nav.profile" as MessageKey, Icon: IconUser, match: (p: string) => p.startsWith("/profile") || p.startsWith("/notifications") },
];
const SIGNED_OUT_TABS = [...TABS.slice(0, 3), { href: "/login", label: "Sign in", key: "nav.signIn" as MessageKey, Icon: IconUser, match: (p: string) => p.startsWith("/login") }];

/** Top bar destinations on desktop. Signed out: only what a visitor can use, plus Sign in. Profile, account settings
 *  and Sign out are in the account menu (decision B). */
export const DESKTOP_LINKS = [
  { href: "/", label: "Home", key: "nav.home" as MessageKey, signedIn: false, match: (p: string) => p === "/" || p.startsWith("/coaches") || p.startsWith("/levels") },
  { href: "/courts", label: "Courts", key: "nav.courts" as MessageKey, signedIn: false, match: (p: string) => p.startsWith("/courts") || p.startsWith("/club") },
  { href: "/play", label: "Find a game", key: "nav.findGame" as MessageKey, signedIn: false, match: (p: string) => p.startsWith("/play") || p.startsWith("/matches") },
  { href: "/me", label: "Bookings", key: "nav.bookings" as MessageKey, signedIn: true, match: (p: string) => p === "/me" || p.startsWith("/me/") || p.startsWith("/me?") || p.startsWith("/bookings") },
  // Paul's brief 16 Dec (WS2): a permanent way to the club side, signed in or out
  // 19 Dec (Paul): coaches have their own way in, independent of any club
  { href: "/for-coaches", label: "For coaches", key: "nav.forCoaches" as MessageKey, signedIn: false, match: (p: string) => p.startsWith("/for-coaches") },
  { href: "/for-clubs", label: "For clubs", key: "nav.forClubs" as MessageKey, signedIn: false, match: (p: string) => p.startsWith("/for-clubs") },
];

/**
 * Player navigation. Phones and tablets (< 1024 px): the bottom tab bar, exactly as before (hidden on
 * staff/admin/auth/pay/coach routes and when signed out). Desktop (≥ 1024 px): a top bar instead.
 */
/**
 * H7 (Session B's round-3 handover): the desktop top bar was in the page after the content, so the first Tab landed
 * in the content and "Skip to content" and the top navigation came last (WCAG 2.4.3). It is now placed in the
 * layout's #top-nav slot, before #main, so keyboard and screen-reader order match what is shown. The phone bar
 * stays after the content. Rendered only on the client (after the sign-in check), so the slot exists; without a
 * slot (tests, other layouts) it stays where it was.
 */
function inTopSlot(bar: React.ReactElement) {
  const slot = document.getElementById("top-nav");
  return slot ? createPortal(bar, slot) : bar;
}

/** photo: the approved version of the account's own profile photo (19 Dec, Paul), or null: initials instead. */
type Account = { id: string; email: string; name: string | null; photo: number | null };

export default function TabBar() {
  const t = useT();
  const path = usePathname();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [counts, setCounts] = useState<NoticeCounts>({ notices: 0, messages: 0 });
  const [account, setAccount] = useState<Account | null>(null);
  // Review of #235 (4 Dec): who the bar is showing, and which read is the latest. When the signed-in identity changes
  // (sign-out and another sign-in in the same tab), the name, email and unread count are reset at once; a read that
  // answers late, from an earlier load or an earlier identity, never overwrites the current account.
  const shownFor = useRef<string | null>(null);
  const latest = useRef(0);
  useEffect(() => {
    const supabase = createClient();
    let alive = true;
    // returns false only for a failed count read (the folded reader then retries once after 5 s)
    const read = (): Promise<boolean> => {
      const n = ++latest.current;
      const current = () => alive && n === latest.current;
      return supabase.auth.getUser().then(async ({ data: { user } }) => {
        if (!current()) return true;
        setSignedIn(!!user);
        const id = user?.id ?? null;
        purgeDeskWalkInsNotOwnedBy(id);   // WS23: no other account's (or a signed-out session's) walk-in guest data stays here
        if (id !== shownFor.current) { shownFor.current = id; setCounts({ notices: 0, messages: 0 }); setAccount(user ? { id: user.id, email: user.email ?? "", name: null, photo: null } : null); }
        if (!user) return true;
        const [countRes, me] = await Promise.all([
          readNoticeCounts(supabase as never, user.id),
          // the account menu's name and initials; a failed read keeps what is shown for THIS account (never blocks the bar)
          (async () => { try { return await supabase.from("profiles").select("name").eq("id", user.id).maybeSingle(); } catch { return null; } })(),
        ]);
        if (!current() || shownFor.current !== user.id) return true;
        if (countRes) setCounts(countRes);   // a failed read keeps what is shown
        const named = me as { data?: { name?: string | null } | null; error?: unknown } | null;
        setAccount((a) => {
          const base = a && a.id === user.id ? a : { id: user.id, email: user.email ?? "", name: null, photo: null };
          return {
            ...base,
            email: user.email ?? "",
            name: named && !named.error && named.data !== undefined ? named.data?.name ?? null : base.name,
            photo: base.photo,
          };
        });
        return !!countRes;
      }, () => false);
    };
    // 0.8.0 (plan §2.4 item 4): every trigger below goes through one folded reader: at most one read in flight, one
    // follow-up for a burst, one retry after 5 s on failure (never stacked)
    const folded = foldedReader(read);
    const load = () => folded.trigger();
    load();
    // H18: the counts are read again when the page is shown again (notices read or received on another device) and
    // when a game page or the chat has just marked something read (H11). Review of #285 (finding 3): also while the
    // page stays open in the foreground: a Realtime change to the player's own notices, and a poll every 30 s while
    // visible (a chat message in an already-unread conversation writes no notice; Realtime may be off). Hidden: none.
    // 0.8.0: also when the browser comes back online, and when Realtime (re)joins (SUBSCRIBED, via NOTICES_CHANGED_EVENT).
    const stopPoll = pollWhileVisible(() => load());
    window.addEventListener(NOTICES_READ_EVENT, load);
    window.addEventListener(NOTICES_CHANGED_EVENT, load);
    window.addEventListener("online", load);
    return () => { alive = false; folded.stop(); stopPoll(); window.removeEventListener(NOTICES_READ_EVENT, load); window.removeEventListener(NOTICES_CHANGED_EVENT, load); window.removeEventListener("online", load); };
  }, [path]);
  // 19 Dec (Paul): the account picture is read when the account changes and on each page change (another tab or
  // device may have changed it), never by the 30-s count poll. null = no photo; a failed read keeps what is shown;
  // an answer for an account no longer shown is ignored.
  const photoFor = account?.id ?? null;
  useEffect(() => {
    if (!photoFor) return;
    let alive = true;
    loadMyPhoto(createClient() as never).then((p) => {
      if (!alive || !p || shownFor.current !== photoFor) return;
      setAccount((a) => (a && a.id === photoFor ? { ...a, photo: p.approved } : a));
    });
    return () => { alive = false; };
  }, [photoFor, path]);
  // 19 Dec (Paul): the profile page announces a new, replaced or removed photo; the picture changes at once, for the
  // account it was announced for only (a late event after an account switch changes nothing)
  useEffect(() => {
    const changed = (e: Event) => {
      const d = (e as CustomEvent<MyPhotoChange>).detail;
      if (!d || d.userId !== shownFor.current) return;
      setAccount((a) => (a && a.id === d.userId ? { ...a, photo: d.version } : a));
    };
    window.addEventListener(MY_PHOTO_CHANGED_EVENT, changed);
    return () => window.removeEventListener(MY_PHOTO_CHANGED_EVENT, changed);
  }, []);
  // Realtime invalidation for the account shown (re-subscribed only when the account changes, not on every page)
  const liveFor = account?.id ?? null;
  useEffect(() => {
    if (!liveFor) return;
    return watchOwnNotices(createClient() as never, liveFor, () => window.dispatchEvent(new Event(NOTICES_CHANGED_EVENT)));
  }, [liveFor]);
  return (
    <>
      {signedIn !== null && !under(path, HIDDEN) && (
        <nav aria-label={t("nav.main")} className="fixed inset-x-0 bottom-0 z-20 border-t border-grid bg-white/95 backdrop-blur lg:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
          <div className={`mx-auto grid max-w-md ${signedIn ? "grid-cols-5" : "grid-cols-4"}`}>
            {(signedIn ? TABS : SIGNED_OUT_TABS).map(({ href, key, Icon, match }) => {
              const on = match(path);
              return (
                <Link key={href} href={href} aria-current={on ? "page" : undefined}
                  className={`relative flex h-16 flex-col items-center justify-center gap-1 text-[12px] ${on ? "font-semibold text-turf" : "font-medium text-[#626e69]"}`}>
                  {/* A+ amendment 4 (Paul, 13 Dec): the selected tab is a filled emerald icon and an emerald label; no red bar */}
                  <span className="relative"><Icon size={25} filled={on} className={on ? "text-turf" : ""} /></span>
                  {t(key)}
                </Link>
              );
            })}
          </div>
        </nav>
      )}
      {signedIn && path === "/" && (
        <div data-testid="home-indicators" className="fixed end-4 top-4 z-20 flex gap-2 lg:hidden" style={{ marginTop: "env(safe-area-inset-top)" }}>
          <NoticeIcons path={path} counts={counts} />
        </div>
      )}
      {signedIn !== null && !under(path, DESKTOP_HIDDEN) && inTopSlot(<DesktopBar path={path} signedIn={signedIn} counts={counts} account={account} />)}
    </>
  );
}

/** The Bell (every notice except chat) and Messages (unread CONVERSATIONS, 0121), each with its own red count. Both
 *  always show; a count only above zero. */
export function NoticeIcons({ path, counts }: { path: string; counts: NoticeCounts }) {
  const t = useT();
  const onMessages = path.startsWith("/messages");
  const item = (href: string, label: string, n: number, on: boolean, icon: React.ReactNode) => (
    <Link href={href} aria-label={n > 0 ? t("nav.unread", { label, n }) : label}
      className={`relative grid h-11 w-11 place-items-center rounded-full border border-grid bg-white shadow-[var(--shadow-card)] focus-visible:outline-2 focus-visible:outline-turf ${on ? "text-turf" : "text-ink"}`}>
      {icon}
      {n > 0 && <span aria-hidden="true" className="absolute -end-1 -top-1 min-w-[18px] rounded-full bg-cedar px-1 text-center text-[11px] font-[700] leading-[18px] text-white ring-2 ring-paper">{countLabel(n)}</span>}
    </Link>
  );
  return (
    <>
      {item("/notifications", t("nav.notifications"), counts.notices, path.startsWith("/notifications"), <IconBell size={22} />)}
      {item("/messages", t("nav.messages"), counts.messages, onMessages, <IconChat size={22} />)}
    </>
  );
}

function DesktopBar({ path, signedIn, counts, account }: { path: string; signedIn: boolean; counts: NoticeCounts; account: Account | null }) {
  const t = useT();
  return (
    <>
    {/* the layout leaves 64 px for a top bar (staff and admin keep theirs); the player bar is 96 high: 32 more here */}
    <div aria-hidden="true" className="hidden h-8 lg:block" />
    <header className="fixed inset-x-0 top-0 z-20 hidden h-24 border-b border-grid bg-white lg:block">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-3 focus:z-30 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:shadow">{t("nav.skip")}</a>
      <nav aria-label={t("nav.main")} className="mx-auto box-border flex h-24 max-w-[1200px] items-center gap-12 px-10">
        <Link href="/" aria-label="MatchSlot home" className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-turf"><BarLockup /></Link>
        <div className="flex items-center">
          {DESKTOP_LINKS.filter((l) => signedIn || !l.signedIn).map(({ href, key, match }) => {
            const on = match(path);
            return (
              <Link key={href} href={href} aria-current={on ? "page" : undefined}
                className={`relative flex h-24 items-center px-4 text-[16px] focus-visible:outline-2 focus-visible:-outline-offset-8 focus-visible:outline-turf ${on ? "font-semibold text-turf" : "font-medium text-muted hover:text-ink"}`}>
                {t(key)}
              </Link>
            );
          })}
        </div>
        <div className="ms-auto flex items-center gap-4">
          {signedIn ? (
            <>
              <NoticeIcons path={path} counts={counts} />
              <AccountMenu key={account?.id ?? "none"} account={account} />
            </>
          ) : (
            <Link href="/login" className="rounded-[14px] bg-turf px-5 py-3 text-[15px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf">Sign in</Link>
          )}
        </div>
      </nav>
    </header>
    </>
  );
}

/** The account menu (decision B): who is signed in, My profile, Account settings (a section of Profile), Sign out.
 *  A real menu button: Esc and a click outside close it; focus returns to the button. Sign out posts to
 *  /auth/signout, which ends this browser's session and lands on Home (decision E). */
function AccountMenu({ account }: { account: Account | null }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    const click = (e: MouseEvent) => { if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", key); document.addEventListener("mousedown", click);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("mousedown", click); };
  }, [open]);
  const label = account?.name ?? account?.email ?? "";
  const item = "flex min-h-11 w-full items-center rounded-xl px-3 text-start text-[15px] font-medium text-ink hover:bg-paper focus-visible:outline-2 focus-visible:outline-turf";
  return (
    <div className="relative">
      <button ref={button} type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`Account, ${initialsOf(label)}`} onClick={() => setOpen((o) => !o)}
        className="flex h-11 items-center gap-1.5 rounded-full pe-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf">
        <AccountPicture account={account} initials={initialsOf(label)} />
        <IconChevronDown size={18} className="text-muted" />
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label="Account" className="absolute end-0 top-14 w-72 rounded-[18px] border border-grid bg-white p-2 shadow-[0_18px_48px_rgba(0,42,25,0.16)]">
          <div className="px-3 pb-2 pt-1.5">
            <div className="text-xs font-semibold uppercase tracking-[0.08em] text-muted">Signed in as</div>
            {account?.name && <div className="mt-1 truncate text-[15px] font-semibold">{account.name}</div>}
            <div className="truncate text-sm text-muted">{account?.email}</div>
          </div>
          <div className="my-1 h-px bg-grid" />
          <Link role="menuitem" href="/profile" onClick={() => setOpen(false)} className={item}>My profile</Link>
          <Link role="menuitem" href="/profile#account" onClick={() => setOpen(false)} className={item}>Account settings</Link>
          <div className="my-1 h-px bg-grid" />
          <form action="/auth/signout" method="post" onSubmit={forgetDeskWalkInsOnSignOut}><button role="menuitem" className={`${item} font-semibold text-cedar`}>Sign out</button></form>
        </div>
      )}
    </div>
  );
}

/** The account picture in the top bar (19 Dec, Paul): the approved profile photo when there is one, the initials
 *  otherwise, and the initials again if the picture cannot be loaded (removed elsewhere, offline). */
function AccountPicture({ account, initials }: { account: Account | null; initials: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = account?.photo != null ? photoUrl(account.id, account.photo) : null;
  if (src && failed !== src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="" aria-hidden="true" width={40} height={40} data-testid="account-photo" onError={() => setFailed(src)}
        className="h-10 w-10 rounded-full bg-grid object-cover" />
    );
  }
  return <span aria-hidden="true" data-testid="account-initials" className="grid h-10 w-10 place-items-center rounded-full bg-turf text-sm font-semibold text-white">{initials}</span>;
}
