/**
 * #205: showing a sport name never needs the database client. Screens import lib/sportNames (an observer of the
 * catalogue query), not lib/sports (which reads the database), so a component like the game hero loads on its own.
 */
it("lib/sportNames and the game hero load without the database client", () => {
  jest.isolateModules(() => {
    expect(() => require("../lib/sportNames")).not.toThrow();
    expect(() => require("../components/game/GameHero")).not.toThrow();
  });
  const src = require("fs").readFileSync(require("path").join(__dirname, "../lib/sportNames.ts"), "utf8");
  expect(src).not.toMatch(/from "\.\/supabase"/);
});
