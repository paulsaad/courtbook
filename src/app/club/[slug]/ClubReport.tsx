"use client";
import ReportAction from "@/components/ReportAction";

/** "Report this club" on a published club's page (0152): the shared report action, as on coaches and games. */
export default function ClubReport({ clubId, name }: { clubId: string; name: string | null }) {
  return <ReportAction target={{ kind: "club", id: clubId }} name={name} />;
}
