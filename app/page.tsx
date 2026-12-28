import { ATLAS_NAME, ATLAS_REGION } from "../lib/atlas-brand";
import DevelopmentCredit from "./components/development-credit";
import Link from "next/link";
import LegacyAtlasLinks from "./components/legacy-atlas-links";

export default function HomePage() {
  return (
    <main id="main-content" tabIndex={-1} className="site-home">
      <LegacyAtlasLinks />
      <section className="home-hero content-width" id="top" aria-labelledby="home-title">
        <div className="home-hero-copy">
          <h1 id="home-title">Rainfall frequency analysis for {ATLAS_REGION}</h1>
          <p>Develop intensity–duration–frequency (IDF) curves from rain gauge records, online precipitation, and CMIP6 climate projections.</p>
          <div className="site-actions">
            <Link className="site-button" href="/analysis" prefetch={false}>Open IDF analysis</Link>
            <Link className="site-button site-button-secondary" href="/guide">Read the guide</Link>
          </div>
          <DevelopmentCredit />
        </div>
        <figure className="home-map">
          {/* The coverage image is rendered from the district boundaries bundled with the Atlas. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/pakistan-district-coverage.webp" width={1526} height={1296} alt={`District boundaries used by ${ATLAS_NAME}`} fetchPriority="high" />
          <figcaption><strong>District coverage</strong><span>161 boundary units in the Atlas dataset</span></figcaption>
        </figure>
      </section>

      <section className="site-section home-workflows" aria-labelledby="workflow-title">
        <div className="content-width">
          <h2 id="workflow-title">From rainfall records to design intensities</h2>
          <dl className="home-workflow-steps">
            <div><dt>Choose data</dt><dd>Upload gauge records or select an online rainfall product or climate model.</dd></div>
            <div><dt>Set the location</dt><dd>Use the gauge coordinates or choose a district polygon for supported sources.</dd></div>
            <div><dt>Fit and compare</dt><dd>Review record coverage and fit IDF curves for the durations and return periods you need.</dd></div>
            <div><dt>Export results</dt><dd>Download curves, Excel tables, and a technical report with the calculation details.</dd></div>
          </dl>
        </div>
      </section>

      <section className="site-section content-width home-resources" aria-label="Analysis resources">
        <article>
          <h2>Compare rainfall sources</h2>
          <p>Check how daily rainfall products agree with a gauge. Use the error metrics and SHAP plots to review their performance at that location.</p>
          <Link className="site-text-link" href="/source-ranking" prefetch={false}>Open source ranking</Link>
        </article>
        <article>
          <h2>Review the methods</h2>
          <p>See what each rainfall source can support, how gauge correction works, and how estimated intensities should be read.</p>
          <Link className="site-text-link" href="/guide#methods">View methods and downloads</Link>
        </article>
      </section>
    </main>
  );
}
