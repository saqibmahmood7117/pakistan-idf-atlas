# Pakistan IDF Atlas

An interactive, source-backed rainfall intensity–duration–frequency (IDF)
analysis workspace for Pakistan. The Atlas can ingest gauge workbooks, retrieve
live gridded precipitation, fit stationary and nonstationary extreme-value
models, and integrate model-specific bias-corrected CMIP6 projection results.

## Website pages

- `/` introduces the Atlas, district coverage, and the analysis workflow.
- `/analysis` contains data selection, the map, IDF curves, and the active report.
- `/source-ranking` compares online products against daily gauge observations. It
  shares the analysis session so a selected source and location can carry over.
- `/guide` covers data requirements, methods, and manual and report downloads.

## What it does

- Reads daily, hourly, and sub-hourly gauge workbooks with automated schema and
  completeness checks.
- Retrieves live ERA5 precipitation through Open-Meteo and CHIRPS precipitation
  through ClimateSERV, with documented provider metadata and browser fallbacks.
- Retrieves model-specific NASA NEX-GDDP-CMIP6 daily precipitation through the
  NASA subset service. LangGraph.js restores verified annual subsets from shared
  server checkpoints and the browser. Only missing years enter the parallel
  retrieval queue. If the subset
  service fails, the Atlas server reads that year's matching NASA Open Data
  NetCDF file as a stream and returns the point or district series. Repeated
  service failures temporarily put this compact archive path first across
  model selections. The optional full-file download applies to one retrieval
  for the selected model, period and location.
- Applies monthly multiplicative quantile delta mapping (QDM) against a gauge
  record or clearly labelled ERA5 reference before fitting future extremes.
- Keeps models separate and summarizes corrected return levels as the
  multi-model median with P10–P90 inter-model spread.
- Imports validated, precomputed bias-corrected CMIP6 workbooks when daily NASA
  retrieval is unavailable.
- Exports traceable Excel workbooks, charts, and a technical report.

The application is a screening and analytical aid. It does not replace local
gauge validation, governing design criteria, or independent hydrologic and
engineering review.

For models with a CF 360-day calendar, the Atlas maps each day to its relative
position in the Gregorian year. It keeps all 360 original daily depths and
leaves unassigned dates empty. Monthly QDM uses the aligned dates. The source
calendar and conversion appear in the result metadata.
[xarray calendar alignment reference](https://docs.xarray.dev/en/stable/generated/xarray.Dataset.convert_calendar.html)

## Reports and user manual

The report is generated from the active data, source, model and method. Revision
4.0 adds equation-by-equation definitions, constant provenance, current coefficient
tables, a worked calculation, a source-aware step-by-step workflow and an acronym
list. It builds on an assessment-at-a-glance panel, a 24-hour decision table with intensity,
depth and annual exceedance probability, and improved A4 typography and tables.
Download controls are available immediately above the report and at its end.

The IDF chart shows colour-matched Excel-style power equations for every return
period, with superscript exponents and log-space R². Each equation fits
`i = c × t^p`, where `t` is minutes and `i` is mm/hour. Equations remain in
the downloaded image, HTML, PDF and Word report. The Excel **IDF Equations**
sheet retains coefficients, exponents and formula-driven values. A curve with
fewer than two supported durations has no duration equation.

Use **Enter duration t → calculate intensity i** above the chart to enter any
duration in minutes within the fitted curve’s range. Select a return period;
intensity (mm/hour) and rainfall depth (mm) update immediately. The default
Sherman mode uses `i=a*T^m/(t+b)^n`; the selectable Excel-style power mode uses
that return period’s full-precision power equation. Invalid or unsupported durations
do not produce an estimate.

- **Print / Save PDF** opens the browser print dialog. Select A4, 100% scale and
  background graphics; inspect the preview before saving.
- **Word report (.docx)** creates a genuine editable Office Open XML document,
  with headings, tables, an embedded chart and page numbers. It replaces the
  previous HTML document saved with a `.doc` extension.
- **Editable HTML** includes the report styles and chart for offline viewing.
- [User manual (PDF)](public/downloads/Pakistan-IDF-Atlas-User-Manual.pdf)
  and [browser-readable manual](public/downloads/Pakistan-IDF-Atlas-User-Manual.html)
  cover source preparation, QC, fitting, CMIP6, interpretation and export.

A complete example is available as [PDF](public/downloads/Pakistan-IDF-Atlas-Sample-Report.pdf),
[Word](public/downloads/Pakistan-IDF-Atlas-Sample-Report.docx) and
[HTML](public/downloads/Pakistan-IDF-Atlas-Sample-Report.html).
**The example uses reproducible synthetic daily rainfall for 1985–2019. It is
for demonstrating the report format, not a location-specific rainfall assessment.**
No real gauge data were supplied for this example. Generate an actual assessment
by loading the required data and exporting the active analysis.

The report module is `lib/report-export.ts`; browser layout and content are in
`app/analysis-workspace.tsx`. The static manual HTML is the editable source for its PDF.
Whenever the manual or report styling changes, reprint the manual/sample in
Chromium and inspect the A4 pages and DOCX chart before committing the artifacts.

## Literature-supported Sherman calibration

The equation family `i=a*T^m/(t+b)^n` is supported by the published literature
listed in `lib/idf-literature.ts` and in the generated report. No coefficients
are borrowed from another region. This implementation is not the 2025 paper’s
IDF-GtzLo algorithm, and literature support does not establish local validation.

The Atlas fits a, m and n in log space for each candidate nonnegative b and
profiles b over `[0, maximum calibrated duration]`. This search bound and objective
are disclosed implementation choices. At least three independently supported
native durations are required to fit b. Derived short-duration rows are excluded
when multiple native durations are available. With insufficient native durations,
b=0 remains an explicitly labelled descriptive simplification; it must not be
presented as an independently calibrated offset. Zero and upper-bound solutions
are identified for review. Calculators reject evaluation outside the calibration
ranges in duration and return period. Log-space R² measures representation fit,
not rainfall accuracy. Independently validate local gauge extremes before design.

## Data sources

| Source | Connection | Native support in the Atlas |
| --- | --- | --- |
| ERA5 | Open-Meteo Historical Weather API | Daily or hourly point/grid-cell data; district sampling where supported |
| ECMWF IFS | Open-Meteo explicit `ecmwf_ifs` archive | Hourly or daily from 2017; point or sampled district mean |
| CHIRPS | SERVIR ClimateSERV | Daily point or polygon statistics |
| MERRA-2 original precipitation | [NASA NCCS CREATE-IP](https://esgf.nccs.nasa.gov/thredds/dodsC/bypass/CREATE-IP/reanalysis/MERRA2/day/atmos/pr.ncml.html) | Daily point extraction, 1980–2019 |
| PERSIANN-CDR v1r1 | [NOAA NCEI](https://www.ncei.noaa.gov/products/climate-data-records/precipitation-persiann) | Daily point extraction with a publication lag; CSV/Excel import in Source ranking |
| CPC Global Unified Gauge-Based | [NOAA PSL](https://psl.noaa.gov/data/gridded/data.cpc.globalprecip.html) | Daily 0.5° land-grid point extraction from 1979 |
| NASA NEX-GDDP-CMIP6 v2 | NASA NCCS THREDDS/NCSS | Daily `pr`, one model/member/scenario at a time |
| Gauge workbooks | Local Excel/CSV import | Daily, hourly, or sub-hourly observations |
| Corrected CMIP6 results | Local Excel import | Model-specific 24-hour GEV return levels and ensemble spread |

ECMWF IFS is an operational model-analysis archive, not a homogeneous long-term
reanalysis. Its shorter record and model upgrades limit rare-event inference.
The product shares Open-Meteo quotas with ERA5; it is not an independent
retrieval-service fallback. District extraction maps a representative 0.1°
request mesh to nearest model cells and is explicitly approximate.

No OpenAI API key is required. Provider requests use public data services and
the imported files remain in the browser workflow.

### Correct an online source against a rainfall gauge

1. Open **Online source data** and select **Apply station bias correction**.
2. Enter the gauge latitude and longitude in decimal degrees (WGS 84). Upload
   daily station totals in millimetres as Excel or CSV, or use the daily record
   already loaded under **Observed Excel data**. Align the daily accumulation
   windows of the gauge and online source.
3. Pick an online dataset and a retrieval period that overlaps the gauge dates.
   Select **Retrieve at station & correct rainfall**. The Atlas retrieves the
   selected source at the entered point.
4. Choose a **Station correction method**. The Atlas fits it on valid common
   days, including dry days. You can switch methods after retrieval, then review
   the calibration and select **View corrected IDF curves** after fitting.
5. Expand **Whole-year rainfall depths** to compare raw, corrected and available
   gauge annual totals. The means use complete calendar years. **Download raw
   and corrected rainfall** saves the paired analysis series. The rainfall and
   IDF workbooks include **Gauge Bias Correction** and **Whole-Year Rainfall**,
   along with the fitted mapping points when using quantile mapping.

| Method | Calibration and application |
| --- | --- |
| Daily linear scaling | Divide the paired means in a centred 31-day calendar window pooled across years. Apply the factor for the rainfall day. [Tudaji et al. (2025), Eq. (3), date-specific scaling](https://doi.org/10.3390/hydrology12080218) |
| Monthly linear scaling | Divide the gauge mean daily depth by the source mean daily depth for each calendar month. Apply that month's factor. [Fang et al. (2015), Eq. (5)](https://doi.org/10.5194/hess-19-2547-2015) |
| Yearly linear scaling | Sum the depths in each complete paired calendar year. Divide the mean gauge annual total by the mean source annual total and apply the resulting factor across the selected record. |
| Empirical quantile mapping | Match monthly source ranks to gauge quantiles, interpolate between fitted depths and continue the largest fitted depth ratio above the calibration range. Zero source depths stay zero. [Fang et al. (2015), §3.2.6](https://doi.org/10.5194/hess-19-2547-2015) |
| Local intensity scaling (LOCI) | Estimate a monthly source cutoff from the paired gauge wet-day count. Set depths at or below it to zero, then multiply retained depths by the ratio of gauge to retained-source wet-day means. [Fang et al. (2015), Eq. (7)](https://doi.org/10.5194/hess-19-2547-2015) |

For July gauge and source means of 6.0 and 4.8 mm/day, the monthly factor is
1.25, so 40 mm becomes 50 mm. With hourly sources, calibration uses complete
UTC rainfall days. The hour ending at midnight belongs to the preceding day.
Quantile mapping and LOCI redistribute each adjusted daily total in proportion
to its original hours, with incomplete source days excluded.

The Atlas calculates annual maxima from the corrected depths and then fits the
IDF curves. Errors in rainfall extremes can remain. Daily data support 24-hour
estimates, and shorter durations still use the Atlas duration-scaling equation.

### Choose an online precipitation source with gauge validation and SHAP

1. Upload daily gauge totals in millimetres. Align the gauge observation window
   with the products’ daily accumulation windows.
2. Open the separate **Source ranking** workspace from the header or from
   **Online source data**. Upload the gauge file there or use the existing daily
   gauge record, enter the coordinates and choose two or more daily sources.
   The Atlas compares only dates available in the gauge and in every selected product.
3. Keep **Mean absolute SHAP** to rank the products by their average absolute
   contributions on validation days. The largest value gets SHAP rank 1 and
   equal scores share a rank. The **Beeswarm** shows a dot for each shared
   validation day and product. The horizontal axis gives the signed contribution
   in mm and blue-to-pink colour shows low-to-high daily rainfall within each
   product. Switch to **Mean importance** for the bar chart. Both plots can be
   downloaded as PNG or SVG. Select a validation date to inspect the individual
   signed contributions.
4. Review the error columns for how each source performs on its own. Use
   **Heavy-rain MAE** for errors at or above the training wet-day 95th percentile,
   **Annual-maximum MAE** for yearly peak-depth error, or **All-day RMSE** for
   general daily agreement. The SHAP rank is displayed in every ordering.
   Use a leading source for point IDF analysis to return to the Atlas with
   that daily product and gauge location selected.

The MERRA-2 connection uses original PRECTOT, while NASA POWER uses the
corrected PRECTOTCORR series. The selected MERRA-2 archive ends on 31 December
2019. CPC includes station measurements, so check whether your validation
station contributed to the grid. If NOAA's PERSIANN-CDR service is unavailable,
import a daily PERSIANN-CDR file for the gauge location using the optional field.

Two common calendar years with at least 90% of dates shared are the minimum
for separate training and validation. The latest fifth of eligible years,
rounded up, is held out. A ridge regression on standardized source depths uses
a penalty of 0.01. Exact interventional linear SHAP attributes each prediction
relative to the training gauge mean. For source *j*, its contribution is the
coefficient in original units times the source depth minus its training mean.
Correlated rainfall products can share influence. [Linear SHAP documentation](https://github.com/shap/shap/blob/master/shap/explainers/_linear.py)

## District spatial bias correction

Select **CMIP6 projections**, an individual model and **District spatial series**.
Load the verified polygon, retrieve the future GCM series, then choose **Automatic**
or **ERA5 reanalysis** and click **Retrieve historical GCM & bias-correction
reference**. The Atlas retrieves the historical GCM series and ERA5 reference
concurrently. The 1985–2014 historical GCM uses the same polygon/cell-weighting
rule as the future extraction. ERA5 uses the documented representative-cell
approximation over that polygon. At least 20 common eligible baseline years are
required. Monthly QDM is applied after spatial aggregation and before extracting
corrected annual maxima; this is a district-series correction, not cell-wise QDM.

A single uploaded gauge is not treated as a district reference. District correction
directly supports 24-hour return levels; point gauge duration ratios are not extended
to district rainfall. Metadata and the **Bias Spatial Audit** workbook sheet retain
the spatial mode, polygon identity/version, model member, grid-cell counts,
reference sampling method and matched baseline years. Changing district, polygon,
mode or model member invalidates the corresponding calibration. Point and district
ensembles are kept separate. A nearest-cell fallback cannot be passed off as a
historical district-average series. ERA5 correction remains reanalysis-corrected,
not gauge-validated.

The Atlas uses native cell centres inside the polygon when available. For a
polygon containing no cell centre, it weights intersecting cells by the area
of their footprints inside that polygon. Both periods use the same rule.

If NASA's subset service is unavailable, the Atlas server streams the matching
annual file and sends the browser daily values for the selected point or district.
Each model, member and year has its own source file. A first retrieval can take
longer while the server reads it. Running the same selection again resumes
from its verified annual subsets. The optional full-file checkbox permits the browser to read the
original files for one retrieval if both compact routes fail. An original file
can exceed 200 MB per year. The retrieval record and workbook identify the service
and spatial method. [NASA public archive](https://registry.opendata.aws/nex-gddp-cmip6/)

LangGraph.js is the workflow framework from the LangChain project. The Atlas uses
an explicit sequence of retrieval steps with no language model or API key.
For historical and future GCM retrieval, the workflow restores saved
years, retrieves a missing annual file, and saves that complete result as one
atomic checkpoint. A checkpoint includes the original rainfall values, calendar
and extraction metadata. Its key includes the model/grid, scenario, realization,
source filename and revision, extraction mode, and a hash of the exact point or
district polygon. Overlapping periods can reuse the same years. Each file is
saved independently, so two runs cannot overwrite each other's progress lists.

The private Atlas website stores these public NASA subsets in its R2 bucket.
The Vercel deployment uses its regional Runtime Cache with a 30-day lifetime.
Vercel may evict entries earlier. A storage outage still allows live analysis
and browser caching. Only complete source-calendar years retrieved by the
server qualify for shared checkpoints. Uploaded gauge records, bias-corrected
series and optional browser-processed full files stay outside that shared store.
To resume after closing the page, select the same inputs and run retrieval again.
The progress line distinguishes years restored by the server and by the browser.
[LangGraph.js](https://docs.langchain.com/oss/javascript/langgraph/overview)
· [Vercel Runtime Cache](https://vercel.com/docs/caching/runtime-cache)

The Atlas resolves known annual filenames locally using NASA's published v2.0
precipitation inventory, including the 1985–2014 baseline for all 35 model/grid
entries. It checks the live catalogue when that inventory lacks the requested
member or years. Rebuild the inventory with `python3 scripts/build-cmip6-archive-catalogue.py`.

When only 24-hour results are available, the chart plots **intensity against
return period** and the calculator provides a fixed-duration result lookup.
It does not display an empty duration axis or attempt to fit a duration equation.
CMIP6 shows 24-hour results by default. In **Daily CMIP6 projections**, enter a
value in **Custom exponent (α)** next to **GCM selection mode**. Use an exponent
greater than 0 and less than 1, supported by local short-duration evidence.
Clear the field to return to 24-hour results.
The Atlas uses `P_t=P_24*(t/1440)^alpha` and `i_t=60*P_t/t` to derive 5–1440-minute
values from the fitted 24-hour depth, after daily bias correction where available.
The same option applies to imported bias-corrected daily ensembles. The report
and Excel workbook record the supplied exponent and identify the derived estimates.
Their intervals carry forward uncertainty from the daily fit only.
The native 3-hour workflow is no longer shown in the source selector.

### Retained native backend (not shown in the source selector)
The former **Native 3-hour projections** implementation is retained in code. The separate ACCESS-CM2 r1i1p1f1
CMIP6 `3hr pr` archive is retrieved through ESGF/CEDA subsets. Historical
1985–2014, selected SSP future data, and hourly ERA5 reference are aggregated
independently to 3, 6, 12 and 24 hours. Each duration uses its own annual maxima
and GEV L-moment fits: `Qcorr(T,d)=Qref,h(T,d)*Qmodel,f(T,d)/Qmodel,h(T,d)`.
This is return-level quantile-change correction, not monthly daily QDM or a
corrected continuous rainfall series. At least 20 common baseline years and
8 future years, each with 90% coverage, are required. Bootstrap intervals use
100 paired-baseline/separate-future year resamples. No 1-hour or shorter
projection is inferred. District model rainfall uses polygon/cell overlap;
ERA5 district sampling is approximate. The coarse 1.25° × 1.875° model and
reanalysis reference do not establish gauge accuracy. Download audit, values,
source URLs and standalone HTML/PDF from this workflow. Failed retrieval stops
without daily-data substitution.

## Bias-corrected CMIP6 workbook format

Use **Import bias-corrected results workbook** in the CMIP6 workspace. The
importer requires these sheets:

- `Read Me`: `Location`, `Reference`, and `Historical overlap` rows.
- `Validation`: a validation title and a check table with result, evidence,
  severity, impact, and required action.
- `Model IDF`: model, member, scenario, period, return period,
  `Primary_Corrected_24h_Depth_mm`, and
  `Primary_Corrected_Intensity_mm_hr`.

An `Ensemble IDF` sheet is optional. When present, the Atlas cross-checks its
P10, median, and P90 summaries against the model-specific rows. Imports are
rejected if coordinates or scenario labels are invalid, depth and intensity do
not reconcile, curves are non-monotonic, return periods differ across models,
or fewer than three models are available.

The workbook supplies model-specific estimates at 24 hours. A custom exponent
can derive shorter durations from those estimates. Analyses of daily rainfall,
stationarity and alternative distributions require the underlying time series.

## Development

Requirements:

- Node.js 22.13 or newer
- npm

```bash
npm ci
npm run dev
```

The development server is normally available at `http://localhost:3000` or at
the URL reported by Vite.

Useful commands:

```bash
npm test
npm run lint
npm run build
npm run validate:artifact
```

`npm test` builds the Vinext/Cloudflare artifact and runs the data-processing,
provider-validation, workbook-import, boundary, CMIP6, and rendered-output test
suite.

## Windows standalone automation app

The `standalone/` folder contains a graphical Windows controller that uses
Selenium to automate the live Atlas. It supports ERA5 daily/hourly, CHIRPS
daily, point or district extraction, and corrected CMIP6 workbook import. Every
run can download the Excel output and chart, save a diagnostic screenshot, run
automatic IDF QA, and append results to a persistent Excel log.

Download the prepared ZIP from the Atlas home page and double-click
`RUN_PAKISTAN_IDF_ATLAS.bat`. The first launch creates its own Python
environment from included offline wheels and repairs incomplete Selenium
installations without contacting PyPI. `BUILD_WINDOWS_EXE.bat`
produces a single windowed executable on a Windows computer and runs a packaging
self-test for Chrome WebDriver and Selenium Manager; the GitHub workflow applies
the same test automatically when the repository is connected.

The installer/build process can work during a PyPI outage. Live Atlas, ERA5,
CHIRPS and CMIP6 retrieval still requires internet access.

## Project layout

```text
app/page.tsx                         Atlas homepage
app/(workspace)/                     Analysis and ranking routes with shared session
app/analysis-workspace.tsx           Interactive analysis and report
app/guide/page.tsx                    Guide and downloads
app/api/online-precipitation/        Live ERA5/CHIRPS/POWER/IMERG gateway
app/api/cmip6-precipitation/         NASA CMIP6 catalogue and annual subsets
lib/observed-idf.ts                  QC, extremes, distributions, uncertainty
lib/cmip6-extremes.ts                QDM and multi-model ensemble calculations
lib/cmip6-workbook.ts                Corrected-results workbook validation
lib/online-precipitation.ts          Provider requests and precipitation plots
tests/rendered-html.test.mjs         Build and analytical regression tests
```

## Method notes

- Annual maxima require at least 90% coverage in each retained year.
- Daily sources directly support 24-hour totals. Shorter durations are shown
  only from native hourly data or explicitly documented observed duration
  ratios.
- Monthly multiplicative QDM preserves the GCM-simulated relative change at
  each quantile while mapping the historical distribution to the selected
  reference.
- Multi-model statistics are calculated across model-specific return levels;
  model-years are never pooled as independent observations.
- P10–P90 model spread is not a 95% sampling-confidence interval.
- The 250- and 500-year levels are extreme extrapolations from short climate
  records and require regional evidence and independent review.

## Deployment

The repository includes the OpenAI Sites/Vinext configuration used by the live
Atlas. The build produces a Cloudflare-compatible worker artifact validated by
`scripts/validate-artifact.sh`.

## Citation and licensing

Provider and methodological references are listed in the generated technical
report inside the application. No open-source license has yet been declared;
add the project owner's chosen license before inviting external reuse or
contributions.

### Rainfall intensity units

Charts display mm/hr and inch/hr in separate panels with independent image downloads. Calculator results retain both unit readouts. Inch/hr equals mm/hr
divided by exactly 25.4. Excel exports include both units and converted interval
bounds; the report includes a dual-unit table. For an inch/hr IDF equation, divide
the metric scale coefficient by 25.4 and keep the exponents and duration unchanged.
Internal fitting and depth calculations remain metric.

### Interactive curves

In each mm/hr or inch/hr chart, click a legend entry to hide/show a return-period
curve. Click a curve to focus it; clear the selection or choose Show all curves
to reset. Moving the pointer shows the nearest **plotted** duration/intensity
point, with return period and units. It does not interpolate extra rainfall
values. Points and legend entries support keyboard focus/Enter/Space, and points
support touch selection. Single-duration frequency plots also show cursor values.

### Permanent uploaded district map

The default map is the user-provided **Districts.zip**, converted to WGS 84
GeoJSON and bundled with the website. It loads automatically on every visit,
without needing another upload. The province/source-unit selectors, map clicks,
representative points, extraction geometry and calibration provenance all use
its 161 named units. This includes the source's combined Kashmir unit and
historical FATA grouping; newer district subdivisions are not invented.
The original ZIP, active GeoJSON and repair audit are downloadable from the map.
See [source and conversion details](docs/map-context-sources.md).

### Precipitation on the selected district map

After a boundary-matched district series is retrieved, the map panel shows
its actual value on the selected polygon. Use the date/hour fields or time
slider to inspect native intervals. Values are precipitation **depth** in mm
and inches, not IDF design intensity. A polygon-wide value represents the
retrieved district series and does not imply within-district uniform rain.

An optional raw source view re-retrieves ERA5/IFS sampling locations or a
single-date CMIP6 NetCDF grid using the selected geometry. Hover/focus cells or
markers for actual values and coordinates. ERA5 sampling is approximate and may
not cover the entire raster. IFS locations are markers because exact native
footprints are not supplied. CMIP6 maps use the same centre-in-polygon rule as
extraction and disclose nearest-cell fallback. Raw cells are **not** independently
bias-corrected; district QDM cannot be relabelled as cell-wise correction.

Displayed maps and data can be downloaded as SVG and CSV, with source and
boundary provenance. Other providers retain the district-series view when their
individual grid values are not exposed. See [method and validation](docs/spatial-precipitation-map.md).

### Average annual rainfall over the retrieved period

The selected-district panel shows mean annual rainfall in mm/year and inches/year,
full-period retrieved rainfall, annual totals and coverage. Annual rainfall is
**the sum of native rainfall depths**, not annual maxima or an IDF intensity.
The mean is the arithmetic average of complete source-calendar year totals.
Partial years, missing days/hours and wholly absent years are identified and
excluded from the mean without filling or annualizing missing rainfall. If all
years are complete, it is the mean for the entire retrieved period; otherwise
the complete-year subset is explicitly labelled. A 365-day model calendar is
handled separately from Gregorian leap years. Preceding-hour records are aligned
to their actual rainfall intervals before assigning years. A mean annual map
view, coverage CSV and Annual Rainfall Excel sheet preserve this basis. The
technical report executive summary includes the same statistic.
