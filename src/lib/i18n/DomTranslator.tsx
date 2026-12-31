"use client";
import { useEffect } from "react";
import { useLocale } from "./I18nProvider";
import { makeTranslator, runSpans, type Translator } from "./catalogue";
// Arabic number agreement (Paul, 23 Dec: "21 درساً"): a byte-for-byte copy of the app's mobile/lib/i18n/numbers.ts
// (i18n.test.tsx compares the two files), so both always agree. Importing the app's file directly would make the
// website's tools read the app's Expo configuration. Applied after translation, before the left-to-right marks.
import { agreeNumbers } from "./numbers";
import { createClient } from "@/lib/supabase/client";

/**
 * M19 (27 Dec): a sport an admin adds later has no entry in the shipped catalogues, so its English name would stay English
 * in Arabic. The admin's own Arabic name (sports.name_ar) becomes the last catalogue: the shipped entries still win for the
 * sports they know, and a new sport reads in Arabic with no deployment. Blank names are skipped.
 */
export function sportsCatalogue(rows: readonly { name_en: string | null; name_ar: string | null }[] | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows ?? []) { const en = r.name_en?.trim(), ar = r.name_ar?.trim(); if (en && ar && /[A-Za-z]/.test(en)) out[en] = ar; }
  return out;
}
async function loadSportNames(): Promise<Record<string, string>> {
  try {
    const { data, error } = await createClient().from("sports").select("name_en, name_ar");
    return error ? {} : sportsCatalogue(data as { name_en: string | null; name_ar: string | null }[]);
  } catch { return {}; }   // never blocks the page's Arabic: the shipped catalogues still apply
}

/**
 * H2 (website Arabic): translates what the page shows, after React has drawn it, from the shared catalogue. Every page,
 * server- or client-rendered, keeps exactly the same code and business logic in both languages; only the words shown
 * change. Text nodes are changed IN PLACE (nodeValue), never replaced, so React keeps updating them normally; a
 * MutationObserver translates whatever React draws next, before the browser paints it.
 * Never translated: anything inside translate="no" or data-no-translate (names, chat messages, notes, addresses,
 * club names entered by people), form values, scripts and styles. Attributes people read: placeholder, aria-label,
 * title, alt.
 * The page stays hidden (html.i18n-pending, globals.css) until the first pass, at most 1.5 s, so English never flashes.
 */
const ATTRS = ["placeholder", "aria-label", "title", "alt"] as const;
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "CODE", "PRE"]);
const INLINE = new Set(["SPAN", "B", "STRONG", "EM", "I"]);

export function skipped(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName) || e.getAttribute("translate") === "no" || e.hasAttribute("data-no-translate")) return true;
  }
  return false;
}

/**
 * Times, ranges and amounts left to right (23 Dec): React often draws a range as separate text nodes ("08:00", "–",
 * "23:00" from {open}–{close}), so the marks go at the run's first and last character across this element's own text
 * nodes (the browser reads an element's adjacent text as one), changed in place like the translation.
 */
export function isolateIn(el: Element) {
  if (skipped(el)) return;
  const texts = Array.from(el.childNodes).filter((c): c is Text => c.nodeType === Node.TEXT_NODE);
  if (texts.length === 0) return;
  // only text nodes that are adjacent count as one run (an element between them breaks it)
  const groups: Text[][] = [];
  let cur: Text[] = [];
  for (const c of Array.from(el.childNodes)) {
    if (c.nodeType === Node.TEXT_NODE) cur.push(c as Text);
    else if (cur.length) { groups.push(cur); cur = []; }
  }
  if (cur.length) groups.push(cur);
  for (const g of groups) {
    const whole = g.map((n) => n.nodeValue ?? "").join("");
    const spans = runSpans(whole);
    if (!spans.length) continue;
    const marks: Array<[number, string]> = [];
    for (const [a, b] of spans) { marks.push([a, "\u2066"], [b, "\u2069"]); }
    // from the end, so earlier offsets stay valid; a mark at a node boundary goes into the node the run is in
    marks.sort((x, y) => y[0] - x[0] || (x[1] === "\u2066" ? 1 : -1));
    const vals = g.map((n) => n.nodeValue ?? "");
    for (const [at, ch] of marks) {
      let off = 0;
      for (let i = 0; i < vals.length; i++) {
        const len = vals[i].length;
        const here = ch === "\u2066" ? at < off + len : at <= off + len && at > off;
        if (here) { const k = at - off; vals[i] = vals[i].slice(0, k) + ch + vals[i].slice(k); break; }
        off += len;
      }
    }
    g.forEach((n, i) => { if (n.nodeValue !== vals[i]) n.nodeValue = vals[i]; });
  }
}

export function translateTree(root: Node, t: Translator) {
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const v = n.nodeValue ?? "";
      if (skipped(n.parentElement)) return;
      const a = agreeNumbers(/[A-Za-z]/.test(v) ? t.translate(v) : v);
      if (a !== v) n.nodeValue = a;
      // times, ranges and amounts left to right, translated or not ("17:00–18:30" has no letters but reads backwards).
      // Only once the element's text nodes are all translated: a mark put into a sibling first (" · fee $" + "1.50")
      // would stop that sibling's entry from matching. A text node changed on its own (React) is the root here.
      if (n === root && n.parentElement) isolateIn(n.parentElement);
      return;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const el = n as Element;
    // a text box's typed text is the person's own, but its label and placeholder are the interface's
    const box = el.tagName === "TEXTAREA" && !skipped(el.parentElement) && el.getAttribute("translate") !== "no" && !el.hasAttribute("data-no-translate");
    if (skipped(el) && !box) return;
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && /[A-Za-z]/.test(v)) { const x = agreeNumbers(t.translate(v)); if (x !== v) el.setAttribute(a, x); }
    }
    if (box) return;
    // a sentence split by emphasis ("Independent, and <span>free</span>") is one entry: translated whole into its first
    // text node, the other parts emptied (nodes kept, so React still owns them). Only plain inline emphasis; a link or
    // any nested element keeps the parts separate.
    const kids = Array.from(el.childNodes);
    if (kids.length > 1 && kids.every((c) => c.nodeType === Node.TEXT_NODE || (c.nodeType === Node.ELEMENT_NODE
        && INLINE.has((c as Element).tagName) && (c as Element).children.length === 0))) {
      const whole = (el.textContent ?? "").replace(/\s+/g, " ").trim();
      // an entry or a pattern for the whole ("{sport} level" drawn as "Padel" + " level": مستوى بادل, word order changed)
      // (a pattern only when the result is wholly Arabic: pieces that are separate values, "Wed 16 Dec" + "Tue 22 Dec",
      // are translated one by one below instead of being run together)
      const tw = t.translate(whole);
      if (tw !== whole && (t.has(whole) || !/[A-Za-z]{3}/.test(tw))) {
        const texts: Node[] = [];
        kids.forEach((c) => (c.nodeType === Node.TEXT_NODE ? texts.push(c) : c.firstChild && texts.push(c.firstChild)));
        const agreed = agreeNumbers(tw);
        texts.forEach((x, i) => { x.nodeValue = i === 0 ? agreed : ""; });
        isolateIn(el);
        if (texts[0]?.parentElement && texts[0].parentElement !== el) isolateIn(texts[0].parentElement);
        return;
      }
    }
    for (const c of kids) walk(c);
    isolateIn(el);
  };
  walk(root);
}

export default function DomTranslator() {
  const locale = useLocale();
  useEffect(() => {
    const html = document.documentElement;
    if (locale !== "ar") { html.classList.remove("i18n-pending"); return; }
    let alive = true;
    let observer: MutationObserver | null = null;
    // places: Lebanon's governorates, districts and seeded towns as the database names them in Arabic (name_ar), so a
    // town or area shown on its own reads in Arabic (generated from the seed; see ar-places.json's test)
    Promise.all([import("../../../mobile/lib/i18n/ar.json"), import("./ar-web.json"), import("../../../mobile/lib/i18n/ar-places.json"), loadSportNames()]).then(([app, web, places, sports]) => {
      if (!alive) return;
      const t = makeTranslator((web.default ?? web) as Record<string, string>, (app.default ?? app) as Record<string, string>,
        (places.default ?? places) as Record<string, string>, sports);
      translateTree(document.body, t);
      html.classList.remove("i18n-pending");
      observer = new MutationObserver((records) => {
        for (const r of records) {
          if (r.type === "characterData") translateTree(r.target, t);
          else if (r.type === "attributes") translateTree(r.target, t);
          else r.addedNodes.forEach((n) => translateTree(n, t));
        }
      });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
    }).catch(() => html.classList.remove("i18n-pending"));
    return () => { alive = false; observer?.disconnect(); };
  }, [locale]);
  return null;
}
