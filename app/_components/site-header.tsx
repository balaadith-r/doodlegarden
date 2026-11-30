import Image from "next/image";
import Link from "next/link";

type NavItem = {
  label: string;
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
    icons: [{ className: "me-flower", src: "/figma/me-flower.svg" }],
  },
];

/**
 * The nav bar. `locked` greys it out and stops it working, for pages that
 * must be finished or left their own way, such as Plant New (Discard, or
 * Proceed after the rarity reveal).
 */
export function SiteHeader({ locked = false }: { locked?: boolean }) {
  return (
    <header className="garden-header">
      <h1 className="sr-only">doodlegarden</h1>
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

          if (locked) {
            return (
              <a aria-disabled="true" className={`nav-link ${className} is-locked`} key={label} role="link">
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
