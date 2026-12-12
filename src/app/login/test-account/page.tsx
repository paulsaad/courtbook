import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { testAccountLoginAllowed } from "@/lib/testAccountLogin";
import { TestAccountForm } from "./TestAccountForm";

export const metadata: Metadata = { title: "Staging test accounts", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Staging only (testAccountLogin.ts): sign-in for the synthetic @courtbook.test device-test accounts. Anywhere else
 *  this page does not exist. */
export default async function TestAccountLoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (!testAccountLoginAllowed()) notFound();
  const { next } = await searchParams;
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[400px] flex-col justify-center gap-5 px-6 py-10">
      <h1 className="text-[26px] font-bold">Staging test accounts</h1>
      <p className="text-[15px] text-muted">Only the synthetic device-test accounts (…@courtbook.test) sign in here, with their own password. This page exists on the staging website only.</p>
      <TestAccountForm next={typeof next === "string" ? next : ""} />
    </main>
  );
}
