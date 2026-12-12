import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main-content" tabIndex={-1} className="site-not-found content-width">
      <h1>Page not found</h1>
      <p>Check the address or open the Atlas from the home page.</p>
      <div className="site-actions">
        <Link className="site-button" href="/">Back to home</Link>
        <Link className="site-button site-button-secondary" href="/analysis" prefetch={false}>Open IDF analysis</Link>
      </div>
    </main>
  );
}
