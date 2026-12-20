import Link from "next/link";

const ITEMS = [
  { href: "/", label: "dashboard", key: "dashboard" },
  { href: "/ipo", label: "ipo & dividends", key: "ipo" },
  { href: "/docs", label: "soroban docs", key: "docs" },
] as const;

export default function SiteNav({
  active,
}: {
  active: (typeof ITEMS)[number]["key"];
}) {
  return (
    <nav className="pt-6 pb-3 mb-4 flex items-center justify-between text-xs font-mono">
      <Link href="/" className="display-italic text-base text-(--color-fg)">
        tradewise<span className="text-(--color-accent)">.stellar</span>
      </Link>
      <ul className="flex flex-wrap gap-x-5 gap-y-2">
        {ITEMS.map((item) => {
          const current = item.key === active;
          return (
            <li key={item.key}>
              <Link
                href={item.href}
                className={
                  current
                    ? "text-(--color-fg) border-b border-(--color-fg) pb-0.5"
                    : "text-(--color-muted) hover:text-(--color-fg) transition-colors"
                }
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
