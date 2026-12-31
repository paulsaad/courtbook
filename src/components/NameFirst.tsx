import Link from "next/link";

/**
 * Approved onboarding (4 Dec): the name is asked only when an activity needs it. In place of Join, Ask to join or Post
 * a game, a person without a name gets this link to the name-only step, which brings them back to the same page;
 * they then tap the action themselves (nothing is joined or posted on their behalf).
 */
export function nameStepHref(next: string): string {
  return `/profile?next=${encodeURIComponent(next)}`;
}

export default function NameFirst({ next, action, className = "" }: { next: string; action: string; className?: string }) {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <Link href={nameStepHref(next)} className="btn btn-primary">Add your name to {action}</Link>
      <p className="text-center text-[13px] text-muted">Players in the game see your name. It takes a few seconds.</p>
    </div>
  );
}
