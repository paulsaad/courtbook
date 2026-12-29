/**
 * The Arabic interface as drawn: a phone whose stored choice is Arabic starts in Arabic (Text, labels, dialogs,
 * mirrored arrows, Arabic dates with Western digits); user-written text is never translated. The English start is the
 * default test environment: every other suite runs in it unchanged (and i18n.test.ts checks switching back).
 */
import { Alert } from "react-native";
import { render, screen } from "@testing-library/react-native";

jest.mock("expo-secure-store", () => ({ getItem: (k: string) => (k === "matchslot.language.v1" ? "ar" : null), setItem: jest.fn(), getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => {}), deleteItemAsync: jest.fn(async () => {}) }));
jest.mock("expo-updates", () => ({ channel: "staging", reloadAsync: jest.fn() }));
jest.mock("../lib/i18n/ar.json", () => ({ "Book a court": "احجز ملعباً", "{0} players": "{0} لاعبين", "Cancel": "إلغاء", "Cancel the booking?": "إلغاء الحجز؟", "Sat": "السبت", "Dec": "كانون الأول", "Opens the club": "يفتح النادي" }));
import { Text } from "../components/Text";
import { Icon } from "../components/Icon";
import * as i18n from "../lib/i18n";
import * as alertMod from "../lib/i18n/alert";
const m = { Text, Icon, i18n, alert: alertMod };

describe("Arabic start (stored choice: Arabic)", () => {
  it("is Arabic, with Arabic dates in Western digits", () => {
    expect(m.i18n.LANG).toBe("ar");
    expect(m.i18n.DISPLAY_LOCALE).toBe("ar-LB-u-nu-latn");
  });
  it("Text draws the Arabic; a sentence with a value keeps the value", async () => {
    await render(<><m.Text>Book a court</m.Text><m.Text>{4} players</m.Text></>);
    expect(screen.getByText("احجز ملعباً")).toBeTruthy();
    expect(screen.getByText("4 لاعبين")).toBeTruthy();
  });
  it("text people wrote is never translated", async () => {
    await render(<m.Text noTranslate>Book a court</m.Text>);
    expect(screen.getByText("Book a court")).toBeTruthy();
  });
  it("screen-reader labels are translated too", async () => {
    await render(<m.Text accessibilityLabel="Opens the club">x</m.Text>);
    expect(screen.getByLabelText("يفتح النادي")).toBeTruthy();
  });
  it("letter spacing is removed (Arabic letters join)", async () => {
    await render(<m.Text variant="title">Book a court</m.Text>);
    const flat = Object.assign({}, ...[screen.getByText("احجز ملعباً").props.style].flat(3).filter(Boolean));
    expect(flat.letterSpacing).toBe(0);
  });
  it("system dialogs: title, message and buttons", () => {
    const spy = jest.fn();
    const fake = { alert: spy as unknown as typeof Alert.alert };
    expect(m.alert.installAlertTranslation(fake)).toBe(true);
    fake.alert("Cancel the booking?", "Book a court", [{ text: "Cancel", style: "cancel" }]);
    expect(spy).toHaveBeenCalledWith("إلغاء الحجز؟", "احجز ملعباً", [{ text: "إلغاء", style: "cancel" }], undefined);
  });
  it("forward and back arrows point the other way; other icons do not", async () => {
    await render(<><m.Icon name="chevronRight" /><m.Icon name="bell" /></>);
    expect(JSON.stringify(screen.getByTestId("icon-chevronRight", { includeHiddenElements: true }).props.style ?? null)).toContain("scaleX");
    expect(JSON.stringify(screen.getByTestId("icon-bell", { includeHiddenElements: true }).props.style ?? null)).not.toContain("scaleX");
  });
});


describe("left-to-right values inside Arabic", () => {
  it("a phone number is isolated so its + stays in front", () => {
    expect(m.i18n.ltr("+961 3 123 456")).toBe("\u2066+961 3 123 456\u2069");
    expect(m.i18n.ltr("")).toBe("");
  });
});
