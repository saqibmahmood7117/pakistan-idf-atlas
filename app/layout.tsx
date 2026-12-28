import { ATLAS_NAME, ATLAS_REGION } from "../lib/atlas-brand";
import DevelopmentCredit from "./components/development-credit";
import type { Metadata } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import SiteHeader from "./components/site-header";
import "./globals.css";
import "./site.css";

const geistSans = localFont({
  src: "./fonts/Geist-Latin.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
  display: "swap",
});

const geistMono = localFont({
  src: "./fonts/GeistMono-Latin.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  display: "swap",
});

const deploymentHost =
  process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL;

export const metadata: Metadata = {
  metadataBase: new URL(
    deploymentHost ? `https://${deploymentHost}` : "http://localhost:3000",
  ),
  title: { default: ATLAS_NAME, template: `%s | ${ATLAS_NAME}` },
  description: `Develop rainfall intensity–duration–frequency curves for ${ATLAS_REGION} using gauge records, online precipitation data and CMIP6 projections.`,
  openGraph: {
    type: "website",
    title: ATLAS_NAME,
    description:
      `Observed, online and CMIP6 rainfall analysis for stationary and nonstationary IDF curves across ${ATLAS_REGION}.`,
    images: [{ url: "/images/idf-curve-logo.png", width: 1254, height: 1254, alt: ATLAS_NAME }],
  },
  twitter: {
    card: "summary",
    title: ATLAS_NAME,
    description:
      `Observed, online and CMIP6 rainfall analysis for stationary and nonstationary IDF curves across ${ATLAS_REGION}.`,
    images: ["/images/idf-curve-logo.png"],
  },
  icons: {
    icon: { url: "/images/idf-curve-logo.png", type: "image/png" },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <SiteHeader />
        {children}
        <footer className="site-footer">
          <div className="site-footer-inner content-width">
            <DevelopmentCredit />
            <nav aria-label="Footer navigation">
              <Link href="/guide#manual">User manual</Link>
              <Link href="/guide#methods">Methods and sources</Link>
              <a href="https://github.com/saqibmahmood7117/pakistan-idf-atlas">GitHub</a>
            </nav>
          </div>
        </footer>
      </body>
    </html>
  );
}
