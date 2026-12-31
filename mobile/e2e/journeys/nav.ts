/** Navigation recorded by the journeys' router stand-in, and the params the screen under test reads. */
let current: Record<string, unknown> = {};
export const log: { how: string; to: unknown }[] = [];
export const params = () => current;
export const setParams = (p: Record<string, unknown>) => { current = p; };
export const go = (how: string, to: unknown) => { log.push({ how, to }); };
export const last = () => log[log.length - 1];
export const clear = () => { log.length = 0; };
