/**
 * Native fingerprint additions (@expo/fingerprint). The iOS permission texts in Arabic (locales/ar.json) are written
 * into the app bundle (ar.lproj/InfoPlist.strings) at build time, but the default fingerprint hashes only the
 * locales' file NAMES from app.json. Without this, a changed Arabic text would keep the same fingerprint, and the
 * update guard would let an update claim a build that still shows the old text. With it, any change to these texts
 * is a native change (a new build), as it really is.
 */
/** @type {import('expo/fingerprint').Config} */
const config = {
  extraSources: [{ type: "file", filePath: "locales/ar.json", reasons: ["iOS permission texts in Arabic (ar.lproj)"] }],
};
module.exports = config;
