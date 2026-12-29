import { tr } from "../../lib/i18n";
import { useRef, useState } from "react";
import { View, StyleSheet } from "react-native";
import { TextInput } from "../TextInput";
import * as Crypto from "expo-crypto";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Text } from "../Text";
import { Button } from "../Button";
import { Card, SectionTitle } from "./ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { dateIn, timeIn } from "../../lib/desk/format";
import { noteErrorText, NOTE_MAX } from "../../lib/desk/notes";
import { color, font, radius, space, TOUCH } from "../../lib/theme";

/**
 * Private desk notes on one booking yet. Staff of the booking's club only; never shown to the player. The
 * text is shown as plain text (never interpreted). Kept only in this screen's query cache, keyed by account and club,
 * so it is gone with a sign-out or club switch; never written to device storage.
 */
export function BookingNotes({ bookingId, tz }: { bookingId: string; tz: string }) {
  const d = useDesk();
  const qc = useQueryClient();
  const key = deskKey(d, "notes", bookingId);
  const q = useQuery({ queryKey: key, queryFn: () => d.source.notes(bookingId) });
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // one request id per note being written: a retry after a lost answer replays it; a new id only after a confirmed add
  const req = useRef(Crypto.randomUUID());
  if (q.data?.kind === "unavailable") return null;   // server without 0145: no notes section at all
  const add = async () => {
    const t = text.trim();
    if (!t) { setMsg("Write something first."); return; }
    if (t.length > NOTE_MAX) { setMsg(`At most ${NOTE_MAX} characters.`); return; }
    setBusy(true); setMsg(null);
    const r = await d.source.addNote(bookingId, t, req.current);
    setBusy(false);
    if (r.kind === "ok") { setText(""); req.current = Crypto.randomUUID(); void qc.invalidateQueries({ queryKey: key }); }
    else { setMsg(noteErrorText(r.kind === "error" ? r.message : undefined)); d.onRefusal(r.kind === "error" ? r.message : undefined); }
  };
  const withdraw = async (id: number) => {
    setBusy(true);
    const r = await d.source.withdrawNote(id);
    setBusy(false);
    if (r.kind === "ok") void qc.invalidateQueries({ queryKey: key });
    else setMsg(noteErrorText(r.kind === "error" ? r.message : undefined));
  };
  const list = q.data?.kind === "ok" ? q.data.value : [];
  return (
    <View style={{ gap: space.sm }} testID="desk-notes">
      <SectionTitle>Staff notes (private, never shown to the player)</SectionTitle>
      <Card>
        {q.isLoading ? <Text variant="secondary">Reading notes…</Text> : q.data?.kind === "error" ? <Text variant="secondary">Couldn't read the notes.</Text> : null}
        {list.length === 0 && q.data?.kind === "ok" ? <Text variant="secondary">No notes.</Text> : null}
        {list.map((n) => (
          <View key={n.note_id} style={st.note} accessible accessibilityLabel={n.body ? `Note by ${n.created_by_name ?? "staff"}, ${dateIn(n.created_at, tz)} ${timeIn(n.created_at, tz)}: ${n.body}` : `Withdrawn note by ${n.created_by_name ?? "staff"}`}>
            <Text variant="caption">{n.created_by_name ?? "Staff"}{n.mine ? " (you)" : ""} · {dateIn(n.created_at, tz)} {timeIn(n.created_at, tz)}</Text>
            {n.body !== null ? <Text variant="body" selectable>{n.body}</Text>
              : <Text variant="secondary">{n.purged ? "Text erased (kept 400 days after the booking)" : `Withdrawn${n.withdrawn_by_name ? ` by ${n.withdrawn_by_name}` : ""}${n.withdrawn_at ? `, ${dateIn(n.withdrawn_at, tz)} ${timeIn(n.withdrawn_at, tz)}` : ""}`}</Text>}
            {n.can_withdraw && n.body !== null ? <Button variant="secondary" label="Withdraw this note" busy={busy} onPress={() => void withdraw(n.note_id)} /> : null}
          </View>
        ))}
        <TextInput value={text} onChangeText={(v) => { setText(v); setMsg(null); }} multiline maxLength={NOTE_MAX + 50} placeholder={tr("Add a note for the staff (not seen by the player)")}
          accessibilityLabel={tr("New staff note")} style={st.input} placeholderTextColor={color.muted} />
        <Text variant="caption" style={{ color: text.trim().length > NOTE_MAX ? color.danger : color.muted }}>{text.trim().length} / {NOTE_MAX} · a note can't be edited; add a new one to correct it</Text>
        {msg ? <Text variant="strong" accessibilityRole="alert">{msg}</Text> : null}
        <Button label="Add note" busy={busy} onPress={() => void add()} />
      </Card>
    </View>
  );
}

const st = StyleSheet.create({
  note: { gap: 2, paddingBottom: space.sm, borderBottomWidth: 1, borderBottomColor: color.line },
  input: { minHeight: TOUCH * 2, borderWidth: 1, borderColor: color.line2, borderRadius: radius.sm, backgroundColor: color.card, padding: space.md, fontFamily: font.regular, fontSize: 16, color: color.ink, textAlignVertical: "top" },
});
