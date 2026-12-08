import Link from "next/link";

/** Phone cards in the Nursery may shrink this much (Inventory: 12%) so 3 rows still fit under the tabs. */
export const NURSERY_SHRINK = 0.25;

const TABS = [
  { label: "Plants", href: "/nursery" },
  { label: "Leaderboards", href: "/nursery/leaderboards" },
  { label: "Users", href: "/nursery/users" },
] as const;

export type NurseryTab = (typeof TABS)[number]["label"];

/** The Nursery's tabs, each its own page, so the browser's back button returns to the same one. */
export function NurseryTabs({ current }: { current: NurseryTab }) {
  return (
    <nav aria-label="Nursery" className="nursery-tabs">
      {TABS.map((tab) =>
        tab.label === current ? (
          <span aria-current="page" className="nursery-tab" key={tab.label}>
            {tab.label}
          </span>
        ) : (
          <Link className="nursery-tab" href={tab.href} key={tab.label}>
            {tab.label}
          </Link>
        ),
      )}
    </nav>
  );
}

