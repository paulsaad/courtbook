/** English interface text. The key names the place; ar.ts must have every key (i18n.test.ts). */
export const en = {
  "nav.home": "Home",
  "nav.courts": "Courts",
  "nav.games": "Games",
  "nav.findGame": "Find a game",
  "nav.bookings": "Bookings",
  "nav.profile": "Profile",
  "nav.signIn": "Sign in",
  "nav.forCoaches": "For coaches",
  "nav.forClubs": "For clubs",
  "nav.main": "Main",
  "nav.skip": "Skip to content",
  "nav.notifications": "Notifications",
  "nav.messages": "Messages",
  "nav.unread": "{label}, {n} unread",
  "lang.label": "Language",
  "lang.en": "English",
  "lang.ar": "العربية",
  "lang.saved": "Language changed.",
} as const;
export type MessageKey = keyof typeof en;
