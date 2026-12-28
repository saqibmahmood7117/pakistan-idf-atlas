"use client";

import { ATLAS_NAME } from "../../lib/atlas-brand";
import Link from "next/link";
import { usePathname } from "next/navigation";

const pages = [
  ["/", "Home"],
  ["/analysis", "IDF analysis"],
  ["/source-ranking", "Source ranking"],
  ["/guide", "Guide"],
] as const;

export default function SiteHeader() {
  const pathname = usePathname();
  return (
    <>
      <a className="site-skip-link" href="#main-content">Skip to content</a>
      <header className="site-header">
        <div className="site-header-inner content-width">
          <Link className="brand" href="/">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="brand-icon" src="/images/idf-curve-logo.png" width={44} height={44} alt="" />
            <span>{ATLAS_NAME}</span>
          </Link>
          <nav aria-label="Main navigation">
            {pages.map(([href, label]) => <Link key={href} href={href} prefetch={false}
              aria-current={pathname === href ? "page" : undefined}>{label}</Link>)}
          </nav>
        </div>
      </header>
    </>
  );
}
