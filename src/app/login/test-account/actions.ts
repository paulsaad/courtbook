"use server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/safeNext";
import { isTestAccountEmail, testAccountLoginAllowed } from "@/lib/testAccountLogin";

export type TestLoginState = { error?: string } | null;

/** Staging only: Supabase Auth's normal password sign-in for a synthetic @courtbook.test account (see
 *  testAccountLogin.ts). The password is passed to Supabase Auth and nowhere else: never logged, stored or echoed.
 *  Every refusal gives the same answer, whatever the reason. */
export async function testAccountSignIn(_p: TestLoginState, form: FormData): Promise<TestLoginState> {
  const refused = { error: "Couldn't sign in." };
  if (!testAccountLoginAllowed()) return refused;
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!isTestAccountEmail(email) || password.length < 8 || password.length > 200) return refused;
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return refused;
  redirect(safeNextPath(String(form.get("next") ?? "") || "/staff"));
}
