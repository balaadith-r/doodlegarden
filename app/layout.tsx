import type { Metadata } from "next";
import { Just_Another_Hand, Katibeh } from "next/font/google";
import { AccountFollower } from "./_account/account-follower";
import "./globals.css";

const handFont = Just_Another_Hand({
  variable: "--font-hand",
  weight: "400",
  subsets: ["latin"],
});

// Only on the Me page's sign-up screens and for the email in settings.
const signUpFont = Katibeh({
  variable: "--font-katibeh",
  weight: "400",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // Other pages show as "Inventory · doodlegarden" and so on.
  title: { default: "doodlegarden", template: "%s · doodlegarden" },
  description: "A hand-drawn isometric garden.",
};

/**
 * The maintenance screen: while MAINTENANCE is "on" (set in Vercel's
 * environment variables, then redeploy), every page shows only this. Read
 * when the site is built, so it costs nothing per visit. Not set locally, so
 * the dev server shows the game as usual.
 */
const maintenance = process.env.MAINTENANCE === "on";

export default function RootLayout({ children }: LayoutProps<"/">) {
  if (maintenance) {
    return (
      <html lang="en" className={`${handFont.variable} ${signUpFont.variable}`}>
        <body>
          <main className="maintenance">
            <h1 className="maintenance-title">Under maintenance</h1>
            <p className="maintenance-hint">doodlegarden will be back soon</p>
          </main>
        </body>
      </html>
    );
  }
  return (
    <html lang="en" className={`${handFont.variable} ${signUpFont.variable}`}>
      <body>
        <AccountFollower />
        {children}
        {/* Only shown on screens too narrow for the game (see globals.css). */}
        <div className="too-small">
          <p className="too-small-title">Window too small</p>
          <p className="too-small-hint">Make it a little wider to keep gardening</p>
        </div>
      </body>
    </html>
  );
}
