/**
 * What is on screen right now, for foreground pushes (plan §3.3): no banner for the chat being read, or for a join
 * request whose game is open (it is highlighted there instead). Screens set and clear it while focused.
 */
let chat: string | null = null;
let game: string | null = null;
let lesson: string | null = null;   // 19 Dec: the lesson chat being read (no banner for its own messages)
export const onScreen = {
  setChat: (m: string | null) => { chat = m; },
  setGame: (m: string | null) => { game = m; },
  setLesson: (l: string | null) => { lesson = l; },
  chat: () => chat,
  game: () => game,
  lesson: () => lesson,
};
