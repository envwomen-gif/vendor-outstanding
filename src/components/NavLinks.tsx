"use client";

import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Payments" },
  { href: "/instant", label: "Instant" },
  { href: "/personal", label: "Personal" },
  { href: "/karigar", label: "Karigar" },
  { href: "/staff", label: "Staff" },
  { href: "/import", label: "Import" },
  { href: "/batches", label: "Batches" },
  { href: "/bene", label: "Bene Master" },
  { href: "/audit", label: "Audit log" },
];

export function NavLinks() {
  const path = usePathname();
  return (
    <>
      {LINKS.map((l) => {
        const active = l.href === "/" ? path === "/" : path === l.href || path.startsWith(`${l.href}/`);
        return (
          <a key={l.href} href={l.href} aria-current={active ? "page" : undefined}>
            {l.label}
          </a>
        );
      })}
    </>
  );
}
