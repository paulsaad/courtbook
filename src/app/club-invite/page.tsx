import AcceptInvite from "./AcceptInvite";

/** Accepting a club invitation. The token is in the link's #fragment: the server never receives it in a URL (logs,
 *  referrers); the page reads it in the browser and sends it once, in a POST, to the accept action. */
export default function ClubInvitePage() {
  return (
    <main className="mx-auto max-w-md p-6 md:max-w-2xl lg:max-w-[720px]">
      <h1 className="text-2xl font-bold">Club invitation</h1>
      <AcceptInvite />
    </main>
  );
}
