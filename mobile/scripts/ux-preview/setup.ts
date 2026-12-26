// jsdom gaps for react-native-web and Expo web modules (preview harness only)
Object.defineProperty(window, "matchMedia", { writable: true, value: (q: string) => ({ matches: false, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) });
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
