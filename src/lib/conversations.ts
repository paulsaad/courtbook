/** Messages inbox page size (my_conversations, 0121): shared by the server page and the client list. */
export const CONVERSATION_PAGE = 30;

/**
 * Where a conversation opens (review of #285, finding 7): the game page in its chat view. Opening a CHAT never marks
 * the game's general notices read (the Bell stays independent of Messages); only opening the game itself does.
 */
export const CHAT_VIEW = "chat";
export const chatHref = (matchId: string) => `/matches/${matchId}?view=${CHAT_VIEW}#chat`;
