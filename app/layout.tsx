import type { Metadata } from "next";
import { Just_Another_Hand, Katibeh } from "next/font/google";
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

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${handFont.variable} ${signUpFont.variable}`}>
      <body>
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
