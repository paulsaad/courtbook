"use client";
import ReportAction from "@/components/ReportAction";

/** "Report this coach" on a coach's page (never on the coach's own): the shared report action (A+ row). */
export default function CoachReport({ coachId, name }: { coachId: string; name: string | null }) {
  return <ReportAction target={{ kind: "coach", id: coachId }} name={name} />;
}
