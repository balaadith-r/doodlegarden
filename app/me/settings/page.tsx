import type { Metadata } from "next";
import { SettingsView } from "../../_account/settings-view";
import { SiteHeader } from "../../_components/site-header";
import { version } from "../../../package.json";

export const metadata: Metadata = {
  title: "Settings",
  description: "Your name, signature and game settings.",
};

/** Settings, from the profile's gear. The nav is locked here: the back arrow is the way out. */
export default function SettingsPage() {
  return (
    <main className="garden-home">
      <SiteHeader current="Me" locked />
      <SettingsView version={version} />
    </main>
  );
}
