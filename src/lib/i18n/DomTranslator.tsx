"use client";
import { useEffect } from "react";
import { useLocale } from "./I18nProvider";
import { makeTranslator, type Translator } from "./catalogue";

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

export function translateTree(root: Node, t: Translator) {
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const v = n.nodeValue ?? "";
      if (/[A-Za-z]/.test(v) && !skipped(n.parentElement)) { const a = t.translate(v); if (a !== v) n.nodeValue = a; }
      return;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const el = n as Element;
    // a text box's typed text is the person's own, but its label and placeholder are the interface's
    const box = el.tagName === "TEXTAREA" && !skipped(el.parentElement) && el.getAttribute("translate") !== "no" && !el.hasAttribute("data-no-translate");
    if (skipped(el) && !box) return;
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && /[A-Za-z]/.test(v)) { const x = t.translate(v); if (x !== v) el.setAttribute(a, x); }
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
        texts.forEach((x, i) => { x.nodeValue = i === 0 ? tw : ""; });
        return;
      }
    }
    for (const c of kids) walk(c);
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
    Promise.all([import("../../../mobile/lib/i18n/ar.json"), import("./ar-web.json"), import("./ar-places.json")]).then(([app, web, places]) => {
      if (!alive) return;
      const t = makeTranslator((web.default ?? web) as Record<string, string>, (app.default ?? app) as Record<string, string>,
        (places.default ?? places) as Record<string, string>);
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
