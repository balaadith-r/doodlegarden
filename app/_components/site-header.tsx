import Image from "next/image";
import Link from "next/link";
import { PageTrail } from "./page-trail";

type NavLabel = "Nursery" | "Inventory" | "Plant New" | "Me";

type NavItem = {
  label: NavLabel;
  className: string;
  /** Pages that exist are links; the rest stay buttons until they are built. */
  href?: string;
  icons: readonly { className: string; src: string }[];
};

const navigation: readonly NavItem[] = [
  {
    label: "Nursery",
    className: "nursery-link",
    href: "/nursery",
    icons: [
      { className: "nursery-cash", src: "/figma/nursery-cash.svg" },
      { className: "nursery-tree", src: "/figma/nursery-tree.svg" },
    ],
  },
  {
    label: "Inventory",
    className: "inventory-link",
    href: "/inventory",
    icons: [
      { className: "inventory-pot-one", src: "/figma/inventory-pot-one.svg" },
      { className: "inventory-pot-two", src: "/figma/inventory-pot-two.svg" },
    ],
  },
  {
    label: "Plant New",
    className: "plant-new-link",
    href: "/plant-new",
    icons: [
      { className: "plant-new-grass", src: "/figma/plant-new-grass.svg" },
      { className: "plant-new-shovel", src: "/figma/plant-new-shovel.svg" },
    ],
  },
  {
    label: "Me",
    className: "me-link",
    href: "/me",
    icons: [{ className: "me-flower", src: "/figma/me-flower.svg" }],
  },
];

/**
 * The nav bar. `current` names the page you're on: its title is greyed out
 * and can't be clicked (so it can't reload the page), and the others work.
 * `locked` greys out every title and stops them all working, for steps that
 * must be finished their own way, such as the rarity reveal (Proceed).
 *
 * The logo goes home to your garden. On the garden itself ("Garden") it just
 * sits there, not greyed (a greyed logo would look broken); locked, it greys
 * out with the rest.
 */
export function SiteHeader({ current, locked = false }: { current?: NavLabel | "Garden"; locked?: boolean }) {
  const logo = <Image alt="" className="nav-logo-image" height={129} loading="eager" src="/figma/logo-plant.svg" width={146} />;
  return (
    <header className="garden-header">
      <PageTrail />
      <h1 className="sr-only">doodlegarden</h1>
      {locked || current === "Garden" ? (
        <span aria-current={current === "Garden" ? "page" : undefined} aria-label="doodlegarden" className={`nav-logo${locked ? " is-locked" : ""}`} role="img">
          {logo}
        </span>
      ) : (
        <Link aria-label="Home: your garden" className="nav-logo" href="/">
          {logo}
        </Link>
      )}
      <nav aria-label="Primary navigation" className="garden-navigation">
        {navigation.map(({ label, icons, className, href }) => {
          const content = (
            <span className="nav-label">
              {icons.map((icon) => (
                <Image alt="" className={`nav-icon ${icon.className}`} height={50} key={icon.src} loading="eager" src={icon.src} width={50} />
              ))}
              {label}
            </span>
          );

          if (locked || label === current) {
            return (
              <a aria-current={label === current ? "page" : undefined} aria-disabled="true" className={`nav-link ${className} is-locked`} key={label} role="link">
                {content}
              </a>
            );
          }

          return href ? (
            <Link className={`nav-link ${className}`} href={href} key={label}>
              {content}
            </Link>
          ) : (
            <button className={`nav-link ${className}`} key={label} type="button">
              {content}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
