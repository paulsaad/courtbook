// The screen gallery: every scene the store set and the review set need, by route, account and state, on the LOCAL
// journey dataset (e2e/journeys/seed*.sql: synthetic people and clubs only). `store: true` = candidate for the store
// listing (store-submission drafts, 7 Dec: Book, Find a game, Game, Chat, Bookings, Profile).
// Accounts: A = Synthetic Alex (organiser, bookings), B = Synthetic Bea (player in A's games), null = signed out.
export const A = "a0000000-0000-4000-8000-00000000000a", B = "b0000000-0000-4000-8000-00000000000b";
const CLUB = "c0000000-0000-4000-8000-00000000000c";
export const scenes = [
  { id: "01-home", title: "Home", route: "/", account: A, store: true },
  { id: "02-courts", title: "Courts: free times by club", route: "/courts", account: A, store: true },
  { id: "03-club-book", title: "Club: pick a time and court", route: `/club/${CLUB}`, account: A, store: true },
  { id: "04-club-info", title: "Club: info", route: `/club/${CLUB}?tab=info`, account: A },
  { id: "05-bookings", title: "Your bookings", route: "/bookings", account: A, store: true },
  { id: "06-booking", title: "A booking", route: "/booking/a1000000-0000-4000-8000-0000000000a1", account: A },
  { id: "07-games", title: "Find a game", route: "/games", account: B, store: true },
  { id: "08-game", title: "A game (organiser)", route: "/game/90000000-0000-4000-8000-0000000000c1", account: A, store: true },
  { id: "09-chat", title: "Game chat", route: "/chat/90000000-0000-4000-8000-0000000000c1", account: B, store: true },
  { id: "10-post", title: "Post a game", route: `/games/post?club=${CLUB}`, account: A },
  { id: "11-activity", title: "Activity (Bell)", route: "/activity", account: A },
  { id: "12-messages", title: "Messages", route: "/messages", account: B },
  { id: "13-profile", title: "Profile", route: "/profile", account: A, store: true },
  { id: "14-coaches", title: "Coaches", route: "/coaches", account: A },
  { id: "15-sign-in", title: "Sign in", route: "/sign-in", account: null, store: true },
  // review only (WS9/WS12, 8 Dec): every API request fails while the phone reports online
  { id: "90-games-dead-network", title: "Find a game, no connection", route: "/games", account: B, deadNetwork: true },
  { id: "91-profile-dead-network", title: "Profile, no connection", route: "/profile", account: A, deadNetwork: true },
  { id: "92-activity-dead-network", title: "Activity, no connection", route: "/activity", account: A, deadNetwork: true },
];
// CSS size and pixel ratio; the file names carry the output pixel size. Store rules (checked 7 Dec, see README):
// App Store iPhone 6.9" 1320x2868 (or 6.5" 1284x2778); Google Play phone: longest side at most twice the shortest.
export const devices = [
  { id: "iphone-6.9", w: 440, h: 956, dpr: 3, store: "app-store" },
  { id: "iphone-6.5", w: 428, h: 926, dpr: 3, store: "app-store" },
  { id: "android-phone", w: 360, h: 720, dpr: 3, store: "google-play" },
  { id: "small-phone", w: 320, h: 568, dpr: 2, store: null },          // review only: the smallest supported layout
];
