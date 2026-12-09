/**
 * Main's one access rule (0121, CONTRACT.md "One access rule"): a conversation is accessible only while the game exists
 * and is not cancelled, the caller organises it or is an accepted player, and has not hidden it. Otherwise
 * conversation_messages and mark_conversation_read raise `no_access`. mark_conversation_read can also answer `busy`
 * while a removal, leave or cancellation is committing: that is retryable, like a network failure.
 */
export class NoAccess extends Error { constructor() { super("no_access"); } }

const messageOf = (e: unknown) => String((e as { message?: unknown } | null)?.message ?? "");
export const isNoAccess = (e: unknown) => e instanceof NoAccess || /\bno_access\b/.test(messageOf(e));
export const isBusy = (e: unknown) => /\bbusy\b/.test(messageOf(e));
