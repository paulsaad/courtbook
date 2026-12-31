// expo-task-manager is applied automatically by Expo prebuild and adds the iOS "fetch" background mode
// (UIBackgroundModes). MatchSlot defines background tasks on Android only (the badge sync, lib/push/PushRoot.tsx);
// iOS applies the badge from the push itself and runs no background code (approved design, plan §10: iOS best effort,
// enableBackgroundRemoteNotifications false). An unused background mode is a capability the app doesn't need and an
// App Review question, so it is removed. Any other background mode is left as it is.
const { withInfoPlist } = require("expo/config-plugins");

module.exports = function withoutIosBackgroundFetch(config) {
  return withInfoPlist(config, (c) => {
    const modes = c.modResults.UIBackgroundModes;
    if (Array.isArray(modes)) {
      const kept = modes.filter((m) => m !== "fetch");
      if (kept.length) c.modResults.UIBackgroundModes = kept;
      else delete c.modResults.UIBackgroundModes;
    }
    return c;
  });
};
