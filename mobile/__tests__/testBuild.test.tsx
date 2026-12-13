/**
 * Store review, 29 Nov (R1): the component preview and other test tools never appear in a store build — the live app
 * on `production` or on the Google Play `pilot` channel (or any other channel). They appear only in development
 * builds, on the live app's internal `preview` channel, and in the CourtBook Staging app.
 */
import { isTestBuild } from "../lib/testBuild";

describe("isTestBuild", () => {
  it.each([
    ["production", "live"], ["pilot", "live"], [null, "live"], [undefined, "live"], ["staging", "live"], ["main", "live"],
    ["production", null], ["pilot", null],
  ])("store build: channel %s, app %s -> no test tools", (channel, variant) => {
    expect(isTestBuild(false, channel as string | null | undefined, variant as string | null)).toBe(false);
  });
  it.each([
    [true, "production", "live"], [false, "preview", "live"], [false, "staging", "staging"], [false, "pilot", "staging"],
  ])("test build: dev %s, channel %s, app %s -> test tools", (dev, channel, variant) => {
    expect(isTestBuild(dev as boolean, channel as string, variant as string)).toBe(true);
  });
});

function withBuild(channel: string, variant: string, dev = false) {
  jest.resetModules();
  (globalThis as { __DEV__?: boolean }).__DEV__ = dev;
  jest.doMock("expo-updates", () => ({ channel, isEnabled: true, updateId: null, runtimeVersion: "1", createdAt: null }));
  jest.doMock("../lib/appIdentity", () => ({ installedVariant: variant }));
}

describe("the component preview in each build", () => {
  const dev = (globalThis as { __DEV__?: boolean }).__DEV__;
  afterEach(() => { (globalThis as { __DEV__?: boolean }).__DEV__ = dev; jest.dontMock("expo-updates"); jest.dontMock("../lib/appIdentity"); });

  it.each([["pilot"], ["production"]])("live app on %s: no link, faults unavailable, the route redirects", (channel) => {
    withBuild(channel, "live");
    expect(require("../lib/testBuild").TEST_BUILD).toBe(false);
    expect(require("../lib/testFaults").faultsAvailable()).toBe(false);
    expect(require("../lib/testFaults").setFault("answer-lost")).toBe(false);
    const React = require("react");
    const { default: Route } = require("../app/design-preview");
    const { Redirect } = require("expo-router");
    const tree = Route() as React.ReactElement;
    expect(tree.type).toBe(Redirect);
    expect(React.isValidElement(tree)).toBe(true);
  });

  it.each([["preview", "live"], ["staging", "staging"]])("channel %s, app %s: the preview is available", (channel, variant) => {
    withBuild(channel, variant);
    expect(require("../lib/testBuild").TEST_BUILD).toBe(true);
    const { Redirect } = require("expo-router");
    const tree = require("../app/design-preview").default() as React.ReactElement;
    expect(tree.type).not.toBe(Redirect);
  });
});

describe("Profile screen source", () => {
  it("gates the preview link on TEST_BUILD, never on a single channel name", () => {
    const src: string = require("fs").readFileSync(require("path").join(__dirname, "../app/(tabs)/profile.tsx"), "utf8");
    expect(src).toMatch(/\{TEST_BUILD && \(\s*<Pressable[^>]*design-preview-link/);
    expect(src).not.toMatch(/Updates\.channel\s*!==?\s*"production"/);
  });
});

describe("connection faults (13 Dec): the staging app only", () => {
  it("the live app on its internal preview channel: test tools yes, connection faults NO", () => {
    withBuild("preview", "live");
    expect(require("../lib/testBuild").TEST_BUILD).toBe(true);
    expect(require("../lib/testFaults").faultsAvailable()).toBe(false);
    expect(require("../lib/testFaults").setFault("answer-lost")).toBe(false);
  });
  it("the staging app: connection faults available", () => {
    withBuild("staging", "staging");
    expect(require("../lib/testFaults").faultsAvailable()).toBe(true);
  });
});
