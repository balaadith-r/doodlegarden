import type { Metadata } from "next";
import { MeView } from "../_account/me-view";
import { SiteHeader } from "../_components/site-header";

export const metadata: Metadata = {
  title: "Me",
  description: "Your profile: your name, signature and pinned plants.",
};

/** Me: sign up (guests), or your profile (signed in). */
export default function MePage() {
  return (
    <main className="garden-home">
      <SiteHeader current="Me" />
      <MeView />
    </main>
  );
}
