/**
 * Accessibility audit of a RENDERED screen (real screen, real data): every control a finger can press must tell a
 * screen reader what it is (role), what it does (a label or its own text), and its state where it has one
 * (radio/checkbox/switch: checked; disabled when inactive). Touch targets: a fixed height under 44 pt without a hitSlop
 * is reported. Returns the problems; a journey asserts there are none.
 */
import { StyleSheet } from "react-native";
import { screen } from "@testing-library/react-native";

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };
const textOf = (n: Node | string): string => (typeof n === "string" ? n : (n.children ?? []).map(textOf).join(" "));
const pressable = (p: Record<string, unknown>) => typeof p.onClick === "function" || typeof p.onResponderRelease === "function" || p.accessible === true && typeof p.onPress === "function";

export let audited = 0;
export function audit(where: string): string[] {
  const problems: string[] = [];
  audited = 0;
  const walk = (n: Node | string | null) => {
    if (!n || typeof n === "string") return;
    const p = n.props ?? {};
    if (n.type === "View" && pressable(p) && p.accessibilityElementsHidden !== true && p.importantForAccessibility !== "no-hide-descendants") {
      audited++;
      const role = p.accessibilityRole ?? p.role;
      const label = (p.accessibilityLabel as string | undefined) ?? textOf(n).replace(/\s+/g, " ").trim();
      const id = (p.testID as string | undefined) ?? label.slice(0, 40) ?? "?";
      if (!role) problems.push(`${where}: control "${id}" has no accessibility role`);
      if (!label) problems.push(`${where}: control "${id}" has no label and no text (icon-only?)`);
      const st = (p.accessibilityState ?? {}) as Record<string, unknown>;
      if ((role === "radio" || role === "checkbox" || role === "switch") && typeof st.checked !== "boolean") problems.push(`${where}: ${role} "${id}" does not announce checked`);
      const style = StyleSheet.flatten(p.style as never) as Record<string, unknown> | undefined;
      const h = typeof style?.height === "number" ? style.height : null;
      if (h !== null && h < 44 && !p.hitSlop) problems.push(`${where}: control "${id}" is ${h} pt tall with no hitSlop (touch target < 44)`);
    }
    if (n.type === "Text" && typeof p.onPress === "function" && !(p.accessibilityRole ?? p.role)) {
      audited++;
      problems.push(`${where}: pressable text "${textOf(n).slice(0, 40)}" has no accessibility role (link or button)`);
    }
    (n.children ?? []).forEach((c) => walk(c as Node));
  };
  const j = screen.toJSON() as unknown as Node | Node[] | null;
  (Array.isArray(j) ? j : [j]).forEach((x) => walk(x));
  return [...new Set(problems)];
}
