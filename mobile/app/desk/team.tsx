import { tr, ltr } from "../../lib/i18n";
import { KeyboardAware } from "../../components/KeyboardAware";
import { useState } from "react";
import { Alert, Platform, RefreshControl, ScrollView, Share, View } from "react-native";
import { TextInput } from "../../components/TextInput";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { requireClub } from "../../components/desk/RequireClub";
import { Text } from "../../components/Text";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Loading } from "../../components/StateView";
import { Card, NotYet, SampleBanner, SectionTitle } from "../../components/desk/ui";
import { deskKey, useDesk } from "../../lib/desk/context";
import { NO_OWNER_TEXT } from "../../lib/desk/setup";
import { offers, RANK_LABEL } from "../../lib/desk/access";
import { dateIn, timeIn } from "../../lib/desk/format";
import { inviteLink, teamSays } from "../../lib/desk/team";
import { usePullRefresh } from "../../lib/pullRefresh";
import type { Invitation, Rank, StaffMember } from "../../lib/desk/types";
import { color, font, radius, space, TOUCH } from "../../lib/theme";

/**
 * Team (Main's draft 0140; the website's /staff/<slug>/team). Owners invite managers and receptionists, change a member's
 * responsibility and remove members; managers invite and remove receptionists. Every removal and role change is confirmed on screen first. The database enforces every rule (this
 * screen only offers what it would allow) and the club always keeps an owner: an owner is changed only by a transfer
 * MatchSlot approves (website). An invitation is a single-use link, shown ONCE, that works for 72 hours; the person
 * who accepts must then be confirmed here (name and masked e-mail shown) before they get any access.
 */
const ask = (title: string, body: string, yes: string, run: () => void) => {
  if (Platform.OS === "web") { if (globalThis.confirm?.(`${title}\n\n${body}`) ?? true) run(); return; }
  Alert.alert(title, body, [{ text: "Cancel", style: "cancel" }, { text: yes, style: "destructive", onPress: run }]);
};
const STATUS: Record<Invitation["status"], string> = { pending: "Link not used yet", awaiting_confirmation: "Accepted: confirm it is them", confirmed: "Confirmed", revoked: "Revoked", expired: "Expired" };

function Team() {
  const d = useDesk();
  const qc = useQueryClient();
  const club = d.club!;
  const owner = club.rank === "owner";
  const members = useQuery({ queryKey: deskKey(d, "team"), enabled: offers(club.rank, "team"), queryFn: () => d.source.team(club.club_id) });
  const invites = useQuery({ queryKey: deskKey(d, "invitations"), enabled: offers(club.rank, "team"), queryFn: () => d.source.invitations(club.club_id) });
  const pull = usePullRefresh(() => [members.refetch(), invites.refetch()]);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [role, setRole] = useState<Rank>("receptionist");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  if (!offers(club.rank, "team")) return <View style={{ padding: space.lg }}><Text>The team is managed by the club's managers and owner.</Text></View>;

  const after = (r: { kind: string; message?: string }, ok: string) => {
    setSaid(r.kind === "ok" ? { ok: true, text: ok } : { ok: false, text: teamSays(r.kind === "error" ? r.message ?? "" : r.kind) });
    void qc.invalidateQueries({ queryKey: deskKey(d, "team") });
    void qc.invalidateQueries({ queryKey: deskKey(d, "invitations") });
    if (r.kind === "error") d.onRefusal(r.message);
  };
  const act = async (key: string, run: () => Promise<{ kind: string; message?: string }>, ok: string) => {
    if (busy) return;
    setBusy(key); setSaid(null);
    try { after(await run(), ok); } finally { setBusy(null); }
  };
  const invite = async () => {
    if (!note.trim()) { setSaid({ ok: false, text: "Write who it is for (a first name is enough), so you can recognise them when they accept." }); return; }
    if (busy) return;
    setBusy("invite"); setSaid(null); setLink(null);
    try {
      const r = await d.source.invite(club.club_id, role, note.trim().slice(0, 80));
      if (r.kind === "ok") { setLink(inviteLink(r.value)); setNote(""); setSaid({ ok: true, text: "Invitation made. Send this link to them yourself; it works once, for 72 hours. It is shown only now." }); }
      else after(r, "");
      void qc.invalidateQueries({ queryKey: deskKey(d, "invitations") });
    } finally { setBusy(null); }
  };

  const list = members.data?.kind === "ok" ? [...members.data.value].sort((a, b) => lvl(b.role) - lvl(a.role) || (a.name ?? "").localeCompare(b.name ?? "")) : [];
  const inv = invites.data?.kind === "ok" ? invites.data.value : [];
  const open = inv.filter((i) => i.status === "pending" || i.status === "awaiting_confirmation");
  const past = inv.filter((i) => !(i.status === "pending" || i.status === "awaiting_confirmation")).slice(0, 10);

  return (
    <KeyboardAware>
    <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxxl }} testID="desk-team"
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}>
      {d.useSample ? <SampleBanner /> : null}
      {said ? <Text variant="strong" accessibilityRole="alert" style={{ color: said.ok ? color.cedarDeep : color.danger }}>{said.text}</Text> : null}

      {members.data?.kind === "ok" && !list.some((m) => m.role === "owner") ? <NotYet title="No owner yet" body={NO_OWNER_TEXT} /> : null}
      <SectionTitle>{`Members${list.length ? ` (${list.length})` : ""}`}</SectionTitle>
      {members.isLoading ? <Loading /> : members.data?.kind === "unavailable" ? <NotYet title="Team not available on this server" body="This part of MatchSlot isn't switched on for this club's server yet. Nothing is shown in its place; use the website meanwhile." /> :
        members.data?.kind !== "ok" ? <NotYet title="Couldn't read the team" body="Pull down to try again." /> : (
          <Card style={{ padding: 0 }}>
            {list.map((m, i) => <MemberLine key={m.profile_id} m={m} last={i === list.length - 1} owner={owner} myRank={club.rank} busy={busy}
              onRole={(to) => void act(`role-${m.profile_id}`, () => d.source.changeMember(club.club_id, m.profile_id, to), `${m.name ?? "They"} ${to === "manager" ? "is now a manager" : "is now a receptionist"}.`)}
              onRemove={() => void act(`rm-${m.profile_id}`, () => d.source.changeMember(club.club_id, m.profile_id, "remove"), "Removed: their access ended now.")} />)}
          </Card>
        )}
      <Text variant="caption">The owner is changed only by an ownership transfer that MatchSlot approves; the club always keeps an owner.</Text>

      <SectionTitle>Invite someone</SectionTitle>
      <Card>
        {owner ? (
          <View style={{ flexDirection: "row", gap: space.sm }} accessibilityRole="radiogroup">
            <Chip label="Receptionist" selected={role === "receptionist"} onPress={() => setRole("receptionist")} role="radio" />
            <Chip label="Manager" selected={role === "manager"} onPress={() => setRole("manager")} role="radio" />
          </View>
        ) : <Text variant="secondary">You can invite receptionists.</Text>}
        <TextInput value={note} onChangeText={setNote} maxLength={80} accessibilityLabel={tr("Who the invitation is for")} placeholder={tr("Who it is for, e.g. Rita, weekend desk")} placeholderTextColor={color.muted}
          style={{ minHeight: TOUCH, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, backgroundColor: color.card, paddingHorizontal: space.md, fontFamily: font.regular, fontSize: 16, color: color.ink }} />
        <Text variant="caption">Write a name you will recognise, not a phone number or e-mail.</Text>
        <Button label={`Make an invitation link (${RANK_LABEL[owner ? role : "receptionist"].toLowerCase()})`} busy={busy === "invite"} onPress={() => void invite()} testID="team-invite" />
        {link ? (
          <View style={{ gap: space.xs }}>
            <Text variant="body" selectable testID="team-link" style={{ fontFamily: font.medium }}>{link}</Text>
            <Button variant="secondary" label="Share the link" onPress={() => void Share.share({ message: link })} />
          </View>
        ) : null}
      </Card>

      <SectionTitle>Invitations</SectionTitle>
      {invites.isLoading ? <Loading /> : invites.data?.kind !== "ok" ? <NotYet title="Couldn't read the invitations" body="Pull down to try again." /> : open.length === 0 ? <Card><Text variant="secondary">No open invitations.</Text></Card> : (
        <Card style={{ padding: 0 }}>
          {open.map((i, k) => (
            <View key={i.id} style={{ padding: space.md, gap: space.xs, borderBottomWidth: k < open.length - 1 ? 1 : 0, borderBottomColor: color.line }} testID="invitation">
              <Text variant="strong">{i.note ?? "Invitation"} · {RANK_LABEL[i.role]}</Text>
              <Text variant="secondary">{STATUS[i.status]} · made {dateIn(i.created_at, club.timezone)} · link works until {dateIn(i.expires_at, club.timezone)} {timeIn(i.expires_at, club.timezone)}</Text>
              {i.status === "awaiting_confirmation" ? (
                <>
                  <Text variant="body">Accepted by {i.accepted_name ?? "an account"}{i.accepted_contact ? ` (${i.accepted_contact})` : ""}. Is this the person you invited?</Text>
                  <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
                    <Button label="Yes, give access" busy={busy === `c-${i.id}`} onPress={() => void act(`c-${i.id}`, () => d.source.decideInvitation(i.id, "confirm"), "Confirmed: they can open the club's workspace now.")} testID={`confirm-${i.id}`} />
                    <Button variant="secondary" label="No, refuse" busy={busy === `r-${i.id}`} onPress={() => ask("Refuse this account?", "It gets no access, and the link stops working.", "Refuse", () => void act(`r-${i.id}`, () => d.source.decideInvitation(i.id, "refuse"), "Refused: that account has no access."))} />
                  </View>
                </>
              ) : (i.created_by_me || owner) ? (
                <Button variant="quiet" label="Revoke the link" busy={busy === `v-${i.id}`} onPress={() => ask("Revoke this link?", "It stops working now.", "Revoke", () => void act(`v-${i.id}`, () => d.source.decideInvitation(i.id, "revoke"), "Revoked."))} />
              ) : null}
            </View>
          ))}
        </Card>
      )}
      {past.length ? <Text variant="caption">Earlier: {past.map((i) => `${i.note ?? "invitation"} (${STATUS[i.status].toLowerCase()})`).join(" · ")}</Text> : null}
    </ScrollView>
    </KeyboardAware>
  );
}

const lvl = (r: Rank | null) => (r === "owner" ? 3 : r === "manager" ? 2 : r === "receptionist" ? 1 : 0);

/** One member. A role change or removal is two steps on screen (the action, then "Yes, …" naming the effect), so it
 *  works the same on every platform and a stray tap changes nothing. */
function MemberLine({ m, last, owner, myRank, busy, onRole, onRemove }: { m: StaffMember; last: boolean; owner: boolean; myRank: Rank; busy: string | null; onRole: (to: "manager" | "receptionist") => void; onRemove: () => void }) {
  const d = useDesk();
  const [asking, setAsking] = useState<null | "role" | "remove">(null);
  const me = m.profile_id === d.account;
  const canRole = owner && !me && m.role !== "owner";
  const canRemove = !me && m.role !== "owner" && (owner || (myRank === "manager" && m.role === "receptionist"));
  const to: "manager" | "receptionist" = m.role === "manager" ? "receptionist" : "manager";
  const who = m.name ?? "this person";
  return (
    <View style={{ padding: space.md, gap: space.xs, borderBottomWidth: last ? 0 : 1, borderBottomColor: color.line }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Text variant="strong" numberOfLines={2}>{m.name ?? "Unnamed"}{me ? " (you)" : ""}</Text>
          {m.email ? <Text variant="caption" numberOfLines={1}>{ltr(m.email)}</Text> : null}
        </View>
        <Text variant="label">{m.role ? RANK_LABEL[m.role] : "Staff"}</Text>
      </View>
      {asking ? (
        <View style={{ gap: space.xs, ...(asking === "remove" ? { backgroundColor: color.dangerSoft, borderRadius: radius.sm, padding: space.sm } : {}) }} accessibilityRole="alert">
          <Text variant="body">{asking === "role" ? `Make ${who} ${RANK_LABEL[to].toLowerCase()}? What they can do here changes now.` : `Remove ${who}? Their access to this club ends now. Their player account is not affected.`}</Text>
          <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
            <Button variant={asking === "remove" ? "dangerSolid" : "primary"} label={asking === "role" ? `Yes, make ${RANK_LABEL[to].toLowerCase()}` : `Yes, remove ${who}`} busy={busy === (asking === "role" ? `role-${m.profile_id}` : `rm-${m.profile_id}`)}
              onPress={() => { const a = asking; setAsking(null); if (a === "role") onRole(to); else onRemove(); }} testID={`confirm-${asking}-${m.profile_id}`} />
            <Button variant="quiet" label="Cancel" onPress={() => setAsking(null)} />
          </View>
        </View>
      ) : canRole || canRemove ? (
        <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
          {canRole ? <Button variant="secondary" label={`Make ${RANK_LABEL[to].toLowerCase()}`} busy={busy === `role-${m.profile_id}`} onPress={() => setAsking("role")} testID={`role-${m.profile_id}`} /> : null}
          {canRemove ? <Button variant="danger" label="Remove" busy={busy === `rm-${m.profile_id}`} onPress={() => setAsking("remove")} testID={`remove-${m.profile_id}`} /> : null}
        </View>
      ) : null}
    </View>
  );
}

export default requireClub(Team, "team");
