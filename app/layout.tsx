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
  title: { default: "Pakistan IDF Atlas", template: "%s | Pakistan IDF Atlas" },
  description: "Observed and live online precipitation extraction, stationary and nonstationary IDF curves, uncertainty, and source metadata for Pakistan.",
  openGraph: {
    type: "website",
    title: "Pakistan IDF Atlas",
    description:
      "Observed, online and CMIP6 rainfall analysis for stationary and nonstationary IDF curves across Pakistan.",
    images: [{ url: "/og.png", width: 1672, height: 941, alt: "Pakistan IDF Atlas" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Pakistan IDF Atlas",
    description:
      "Observed, online and CMIP6 rainfall analysis for stationary and nonstationary IDF curves across Pakistan.",
    images: ["/og.png"],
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
