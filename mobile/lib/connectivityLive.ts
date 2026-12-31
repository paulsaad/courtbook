import NetInfo from "@react-native-community/netinfo";
import { Connectivity } from "./connectivity";
/** The app's one connectivity reader (lib/connectivity.ts). */
export const connectivity = new Connectivity({
  now: () => Date.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
  refresh: () => NetInfo.refresh(),
});
