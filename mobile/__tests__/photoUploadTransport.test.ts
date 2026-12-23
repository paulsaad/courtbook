/**
 * c6 acceptance S8 (23 Dec): the photo never left the phone. Expo's global fetch (expo/fetch) can't encode React
 * Native's { uri } FormData part, so the request was refused before any connection and the app said "We're not sure your
 * photo was saved". The upload now goes through expo-file-system's native multipart upload (File.upload).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const mockDiagnose = jest.fn();
jest.mock("../lib/diagnostics", () => ({ diagnose: (d: string) => mockDiagnose(d) }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), auth: { getSession: jest.fn() } } }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging", serverVariant: "staging" }));

import { sendPhotoFile, uploadPhoto, PHOTO_TEXT, type PhotoUpload } from "../lib/playerPhoto";
import { UploadType } from "expo-file-system";

const file = { uri: "file:///data/user/0/app.matchslot.mobile/cache/ImageManipulator/a.jpg", type: "image/jpeg", size: 180_000 };
beforeEach(() => mockDiagnose.mockReset());

it("sends the local file itself as multipart part \"file\", JPEG, POST, with only the Bearer token", async () => {
  const upload = jest.fn<ReturnType<PhotoUpload>, Parameters<PhotoUpload>>(async () => ({ status: 200, body: '{"version":7,"state":"approved"}' }));
  const r = await sendPhotoFile("https://staging.matchslot.app/api/player-photo", "tok", file, upload);
  expect(upload).toHaveBeenCalledWith(file.uri, "https://staging.matchslot.app/api/player-photo", {
    httpMethod: "POST", uploadType: UploadType.MULTIPART, fieldName: "file", mimeType: "image/jpeg", headers: { Authorization: "Bearer tok" }, sessionType: "foreground",
  });
  expect(r).toEqual({ status: 200, body: { version: 7, state: "approved" } });
  expect(mockDiagnose).not.toHaveBeenCalled();
});

it("every HTTP answer reaches the existing mapping (refusals keep their own sentence)", async () => {
  const paused = "New photos are paused for now. Your current photo hasn't changed. Please try again later.";
  const upload: PhotoUpload = async () => ({ status: 503, body: JSON.stringify({ error: paused, code: "uploads_paused" }) });
  const r = await uploadPhoto(file, {
    online: () => true, server: "https://staging.matchslot.app", session: async () => ({ userId: "u1", token: "tok" }),
    send: (url, token, f) => sendPhotoFile(url, token, f, upload),
  }, "u1");
  expect(r).toEqual({ ok: false, message: expect.stringContaining("paused") });
});

it("no answer: diagnosed, and the person is told it may not be saved (unchanged)", async () => {
  const upload: PhotoUpload = async () => { throw new Error("socket closed"); };
  const r = await uploadPhoto(file, {
    online: () => true, server: "https://staging.matchslot.app", session: async () => ({ userId: "u1", token: "tok" }),
    send: (url, token, f) => sendPhotoFile(url, token, f, upload),
  }, "u1");
  expect(r).toEqual({ ok: false, message: PHOTO_TEXT.unconfirmed, uncertain: true });
  expect(mockDiagnose).toHaveBeenCalledWith("photo_upload_no_answer");
});

it("a 200 that is not the route's JSON (an HTML page) is diagnosed", async () => {
  const r = await sendPhotoFile("https://x", "t", file, async () => ({ status: 200, body: "<html>login</html>" }));
  expect(r).toEqual({ status: 200, body: null });
  expect(mockDiagnose).toHaveBeenCalledWith("photo_upload_unreadable");
});

it("guard: the photo upload is never built on FormData + fetch again (expo/fetch refuses the { uri } part)", () => {
  const src = readFileSync(join(__dirname, "../lib/playerPhoto.ts"), "utf8");
  expect(src).not.toMatch(/new FormData\(/);
  expect(src).toMatch(/new FsFile\(uri\)\.upload\(url, o\)/);
  // and the reason still holds in the installed Expo: its fetch encoder refuses anything but text, Blob or bytes()
  const enc = readFileSync(require.resolve("expo/src/winter/fetch/convertFormData.ts"), "utf8");
  expect(enc).toMatch(/`uri` is not supported for React Native's FormData/);
});
