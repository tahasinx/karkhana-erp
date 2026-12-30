"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function Nav({ links }: { links: { href: string; label: string; kind: string }[] }) {
  const path = usePathname();
  return (
    <ul>
      {links.map((l) => {
        const here = l.href === "/" ? path === "/" : path.startsWith(l.href);
        return <li key={l.href} className={`k-${l.kind}`}><Link href={l.href} aria-current={here ? "page" : undefined}>{l.label}</Link></li>;
      })}
    </ul>
  );
}
