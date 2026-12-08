/**
 * Fired after this page marked notices read, so the tab bar's counts (and the Messages inbox) re-read at once.
 * 0.8.0 (plan §2.4): the website no longer marks anything when a page is opened or rendered. Notices are marked only when
 * their content has been seen (src/components/seen/Seen.tsx, src/lib/seen/). `markGameNoticesRead` (W2) is removed.
 */
export const NOTICES_READ_EVENT = "courtbook:notices-read";
