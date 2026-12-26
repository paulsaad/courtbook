// jsdom gaps for react-native-web and Expo web modules (preview harness only)
Object.defineProperty(window, "matchMedia", { writable: true, value: (q: string) => ({ matches: false, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) });
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// phone size for screens that read the window (Galaxy A17 ≈ 384×854 dp by default; UX_W / UX_H to change)
const W = Number(process.env.UX_W ?? 384), H = Number(process.env.UX_H ?? 854);
Object.defineProperty(window, "innerWidth", { configurable: true, value: W });
Object.defineProperty(window, "innerHeight", { configurable: true, value: H });
Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: W });
Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: H });
