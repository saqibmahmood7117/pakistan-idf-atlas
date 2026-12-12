import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Guide and downloads",
  description: "Read the Atlas workflow, rainfall data requirements, and bias correction methods. Download the user manual and sample report.",
};

export default function GuidePage() {
  return (
    <main id="main-content" tabIndex={-1} className="site-guide">
      <div className="content-width guide-layout">
        <div className="guide-intro">
          <h1>Guide and downloads</h1>
          <p>Choose a rainfall record, understand its duration limits, and review the methods before running an analysis.</p>
        </div>
        <nav className="guide-navigation" aria-label="Guide contents">
          <a href="#getting-started">Getting started</a>
          <a href="#methods">Methods and sources</a>
          <a href="#manual">Manual and sample report</a>
        </nav>
        <div className="guide-content">
          <section id="getting-started" aria-labelledby="guide-start-title">
            <h2 id="guide-start-title">Getting started</h2>
            <ol>
              <li>Open <Link href="/analysis#source" prefetch={false}>IDF analysis</Link> and choose observed Excel data, an online source, or daily CMIP6 projections.</li>
              <li>Use the gauge coordinates for point analysis. For district analysis, select a district from the province list or the map.</li>
              <li>Load or retrieve the data. Review the period, eligible years, and analysis method before reading the curves.</li>
              <li>Export the workbook, chart, or technical report from the results workspace.</li>
            </ol>
          </section>
          <section id="methods" aria-labelledby="guide-methods-title">
            <h2 id="guide-methods-title">Methods and sources</h2>
            <dl className="guide-methods">
              <div><dt>Gauge observations</dt><dd>Upload Excel or CSV with dates or timestamps and rainfall depth in millimetres. Daily depths support 24-hour analysis. Native hourly records support rolling durations from 1 to 24 hours.</dd></div>
              <div><dt>Online precipitation</dt><dd>Query the selected product for a point or, where supported, a district. At a gauge point, use overlapping daily station data to fit linear scaling, empirical quantile mapping, or local intensity scaling.</dd></div>
              <div><dt>Climate projections</dt><dd>Choose a NASA NEX-GDDP-CMIP6 model, scenario, and period. Daily projections support 24-hour fits. Any shorter-duration estimates use the duration scaling documented in the analysis.</dd></div>
              <div><dt>Rainfall frequency</dt><dd>The Atlas fits selected distributions to eligible annual maxima. An IDF curve relates average storm intensity to duration and return period, which helps estimate design rainfall for drainage and flood studies.</dd></div>
            </dl>
            <p className="guide-note">Review gauge agreement, record length, and the reported uncertainty before using an estimate in design.</p>
          </section>
          <section id="manual" aria-labelledby="guide-manual-title">
            <h2 id="guide-manual-title">Manual and sample report</h2>
            <div className="guide-download">
              <div><h3>User manual</h3><p>Step-by-step instructions for data retrieval, correction, curve fitting, and exports.</p></div>
              <div className="site-actions">
                <a className="site-button" href="/downloads/Pakistan-IDF-Atlas-User-Manual.pdf" download>Download manual PDF</a>
                <a className="site-text-link" href="/downloads/Pakistan-IDF-Atlas-User-Manual.html">Read manual online</a>
              </div>
            </div>
            <div className="guide-download">
              <div><h3>Sample technical report</h3><p>An example assessment generated from synthetic daily rainfall.</p></div>
              <div className="site-actions">
                <a className="site-button site-button-secondary" href="/downloads/Pakistan-IDF-Atlas-Sample-Report.pdf" download>Download sample PDF</a>
                <a className="site-text-link" href="/downloads/Pakistan-IDF-Atlas-Sample-Report.docx" download>Download sample Word file</a>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
