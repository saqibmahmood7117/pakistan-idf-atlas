import { IDF_LITERATURE } from "../../lib/idf-literature";
import { shermanCalibrationNote, shermanIntensity, fitPowerEquation, powerIntensityAtDuration, type ShermanEquationFit } from "../../lib/idf-design";
import { PERIODS, type ResultRow } from "../../lib/observed-idf";

export const REPORT_ACRONYMS = [
  ["API", "Application programming interface", "Interface used to request provider data."],
  ["AEP", "Annual exceedance probability", "Chance of exceeding a return level in one year; conditional on the evaluation year for a nonstationary model."],
  ["AICc", "Akaike information criterion, corrected", "Compares likelihood-based models with a penalty for parameters and small samples."],
  ["AMS", "Annual-maxima series", "One eligible maximum per year for each supported duration."],
  ["CDF", "Cumulative distribution function", "Probability that a fitted rainfall maximum is at or below the specified depth."],
  ["CF", "Climate and Forecast conventions", "Metadata conventions used to interpret NetCDF units and calendars."],
  ["CHIRPS", "Climate Hazards Group InfraRed Precipitation with Station data", "Daily gridded precipitation product; not an hourly gauge record."],
  ["CI", "Confidence interval", "Sampling interval under a stated statistical procedure; not total uncertainty."],
  ["CMIP6", "Coupled Model Intercomparison Project Phase 6", "Coordinated climate-model experiments."],
  ["CSV", "Comma-separated values", "Plain-text tabular input format."],
  ["DOCX / XLSX", "Office Open XML document / workbook", "Editable Word report / Excel calculation workbook."],
  ["DEM", "Digital elevation model", "Gridded elevation source for flow-path slope."],
  ["ENSO", "El Niño–Southern Oscillation", "Climate variability that may be represented by an annual covariate."],
  ["ERA5", "ECMWF Reanalysis version 5", "Reanalysis precipitation reference; not a local rain gauge."],
  ["ECMWF", "European Centre for Medium-Range Weather Forecasts", "Producer of ERA5 reanalysis."],
  ["EV1", "Extreme Value Type I", "Gumbel distribution."],
  ["GCM", "Global climate model", "A model supplying historical or future precipitation."],
  ["GEV", "Generalized extreme value", "Location–scale–shape distribution for block maxima."],
  ["GLO-90", "Global 90-metre elevation product", "Copernicus DEM product used in the geometry workflow."],
  ["HEC-HMS", "Hydrologic Engineering Center Hydrologic Modeling System", "A potential source of uploaded watershed flow-path geometry."],
  ["HTML / PDF", "Hypertext Markup Language / Portable Document Format", "Browser-readable / fixed-layout report downloads."],
  ["IDF", "Intensity–duration–frequency", "Relationship between rainfall intensity, storm duration and exceedance frequency."],
  ["IFS", "Integrated Forecasting System", "ECMWF operational model archive used for hourly/daily precipitation from 2017; model upgrades and a short record require review."],
  ["IMD", "India Meteorological Department", "Associated with the cube-root daily depth reduction approach."],
  ["IMERG", "Integrated Multi-satellitE Retrievals for GPM", "Satellite precipitation product; GPM means Global Precipitation Measurement."],
  ["KS", "Kolmogorov–Smirnov", "Distribution-distance diagnostic used with probability integral transforms."],
  ["LP3", "Log-Pearson Type III", "Distribution fitted to base-10 log annual maxima."],
  ["LOCI", "Local intensity scaling", "Station correction that adjusts wet-day occurrence and mean wet-day depth."],
  ["MAE", "Mean absolute error", "Average absolute difference between an online product and the gauge over the stated validation sample."],
  ["MLE", "Maximum likelihood estimation", "Chooses parameters that maximize the likelihood of the retained sample."],
  ["NASA", "National Aeronautics and Space Administration", "Provider of the NEX-GDDP-CMIP6 archive and POWER service."],
  ["NEX-GDDP", "NASA Earth Exchange Global Daily Downscaled Projections", "Daily downscaled climate projections; the selected CMIP6 model/member is retained."],
  ["NCSS", "NetCDF Subset Service", "Retrieves requested subsets of climate archive files."],
  ["NLL", "Negative log likelihood", "Fit or evaluation score computed from the probabilities assigned by the model. Smaller scores indicate better agreement on the same sample."],
  ["NOAA", "National Oceanic and Atmospheric Administration", "Provider of supported climate-index series."],
  ["OCHA / COD-AB", "Office for the Coordination of Humanitarian Affairs / Common Operational Dataset – Administrative Boundaries", "Administrative-boundary provenance; not a rainfall measurement."],
  ["ONI", "Oceanic Niño Index", "An ENSO index; matching season and year definitions matters."],
  ["P10 / P90", "10th / 90th percentile", "Lower/upper inter-model summaries; distinct from sampling confidence limits."],
  ["PIT", "Probability integral transform", "Maps observations through a fitted CDF to assess residual behavior; CDF means cumulative distribution function."],
  ["PMF", "Probable maximum flood", "A separate flood-design concept; not a 500-year rainfall quantile."],
  ["POWER", "Prediction Of Worldwide Energy Resources", "NASA data service offering gridded meteorological variables."],
  ["QC / QA", "Quality control / quality assurance", "Record checks / broader review of the workflow and outputs."],
  ["QDM", "Quantile delta mapping", "Bias adjustment preserving relative simulated precipitation changes at a quantile."],
  ["QM", "Quantile mapping", "Uses paired source and gauge samples to map rainfall onto the gauge distribution."],
  ["QGIS", "QGIS geographic information system", "A potential tool for preparing flow-path geometry."],
  ["RMSE", "Root mean square error", "Average magnitude of quantile residuals on the stated scale."],
  ["SHAP", "SHapley Additive exPlanations", "Measures each online product's contribution to the joint gauge-prediction model."],
  ["SSP", "Shared Socioeconomic Pathway", "Conditional future scenario, such as SSP2-4.5 or SSP5-8.5."],
  ["UTC", "Coordinated Universal Time", "Timestamp reference retained for online hourly records."],
  ["WMO", "World Meteorological Organization", "Source of climate-data quality guidance."],
] as const;

export function ReportAcronyms() {
  return <section id="report-acronyms" className="report-section section-break">
    <h2>Appendix E · List of acronyms and abbreviations</h2>
    <p>This list covers terms used in the report and supported workflows. A listed product or method is not necessarily used in the active analysis.</p>
    <div className="report-table-wrap"><table><caption>Table E-1. Acronyms, full names and interpretation</caption><thead><tr><th>Acronym</th><th>Full name</th><th>Meaning here</th></tr></thead><tbody>{REPORT_ACRONYMS.map(([short, full, meaning]) => <tr key={short}><th scope="row">{short}</th><td>{full}</td><td>{meaning}</td></tr>)}</tbody></table></div>
  </section>;
}

const EQUATIONS = [
  ["A1 · Return period and exceedance", "AEP = 1/T; F = 1 − 1/T", "T is the selected return period in years; AEP is a probability, and F is the non-exceedance probability supplied to the fitted distribution. Multiply AEP by 100 for percent. T is a design/user selection, not estimated from the number of observations. For T=100, F=0.99 and AEP=1%. In nonstationary analysis these probabilities refer to the stated year or covariate value."],
  ["A2 · Coverage and annual maxima", "coverage = valid intervals / expected intervals; Mᵧ,ᴅ = max(eligible duration-D totals in year y)", "Valid intervals come from QC-accepted dates/timestamps. Expected counts follow the calendar and native interval. The 0.90 coverage threshold is a fixed software eligibility rule, not a fitted constant. D is the duration: daily data supply one-day totals; hourly windows must contain consecutive observations. n counts retained years, not daily records. The minimum 8 stationary or 20 nonstationary maxima is an eligibility threshold, not proof of accuracy."],
  ["A3 · Rainfall depth and intensity", "i = 60P/t; P = it/60", "P is accumulated depth in mm, t is duration in minutes and i is mean intensity in mm/hour. The number 60 converts minutes to hours. For 24 hours, t=1440 and i=P/24. Depth comes from a fitted return level or an explicitly derived duration; intensity is a unit conversion, not another independent measurement."],
  ["A4 · Daily duration scaling", "P(t) = P₂₄(t/1440)^α, i(t) = (P₂₄/24)(t/1440)^(α−1)", "P₂₄ is the fitted 24-hour depth in mm and t is duration in minutes. When scaling is enabled, the supplied exponent α controls how depth changes with duration. Use local short-duration rainfall data to select α. The constants 1440 and 24 are the minutes and hours in a day. At 24 hours, t/1440 equals 1 and the equation gives P₂₄."],
  ["A5 · Power trendline for one return period", "i = c × tᵖ; X = ln(t); Y = ln(i); p = Σ[(X−X̄)(Y−Ȳ)] / Σ[(X−X̄)²]; c = exp(Ȳ−pX̄)", "One log–log least-squares regression is fitted to the positive displayed duration/intensity pairs for each T separately. X̄ and Ȳ are means of log durations and log intensities. c is the fitted intercept transformed back to intensity units; p is the fitted duration slope and is dimensionless. c depends on using minutes and mm/hour. The implied value at one minute is outside the usual fitted range and is not an observed one-minute intensity."],
  ["A6 · Trendline goodness of fit", "R² = 1 − Σ(Y−Ŷ)² / Σ(Y−Ȳ)²; Ŷ = ln(c) + p ln(t)", "Y is log intensity and Ŷ is its fitted log value. The numerator is residual sum of squares and the denominator is total log-space variation. The implementation bounds displayed R² to [0,1]. R² near one shows that a power equation reproduces the plotted points; it does not validate the rainfall data or extreme-value model. An exact power disaggregation can yield R²=1 by construction."],
  ["A7 · GEV return level", "z_T = μ + (σ/ξ)[{−ln(F)}^(−ξ) − 1]", "z_T is depth in mm, μ is location in mm, σ>0 is scale in mm, ξ is dimensionless tail shape, and F=1−1/T. Stationary GEV uses sample L-moments of eligible annual maxima. Sorted observations supply probability-weighted moments b₀, b₁ and b₂ using rank weights 1, j/(N−1) and j(j−1)/[(N−1)(N−2)] for zero-based ascending rank j, averaged across N positive maxima. Then L₂=2b₁−b₀, L₃=6b₂−6b₁+b₀ and τ₃=L₃/L₂. Set C=2/(3+τ₃)−ln(2)/ln(3); the implemented shape approximation is k=7.859C+2.9554C². The numbers 7.859 and 2.9554 are fixed L-moment approximation coefficients, not locally fitted rainfall constants. Scale follows σ=L₂k/[(1−2^(−k))Γ(1+k)] and location μ=b₀−σ[1−Γ(1+k)]/k, with a separate near-zero-k limit. The stationary implementation uses the opposite shape sign k=−ξ internally; this is a parameter convention, not a different distribution. As ξ→0, use the Gumbel limit. Nonstationary GEV parameters are estimated by MLE, not L-moments. Actual values must be read from the active fit/diagnostic output, not assumed from this generic formula."],
  ["A8 · Gumbel EV1", "z_T = μ − β ln[−ln(F)]; β = s√6/π; μ = x̄ − γβ", "x̄ and s are the mean and sample standard deviation of the positive annual-maxima depths. β is scale in mm and μ is location in mm, estimated by sample moments. π is the mathematical constant 3.14159… and γ≈0.5772156649 is the Euler–Mascheroni constant. These two constants are not calibrated to the rainfall record."],
  ["A9 · Log-Pearson III", "log₁₀(z_T) = μ_log + K(T,G)σ_log", "Take base-10 logs of positive annual maxima. μ_log and σ_log are their mean and sample standard deviation; G is adjusted sample skew in log space. K is the Pearson III frequency factor determined by T and G through the distribution quantile, not a fixed user constant. The implementation evaluates a shifted/scaled Gamma quantile with skew sign handling; the near-zero-skew limit is normal in log space. This comparison is not a full Bulletin 17C analysis."],
  ["A10 · Lognormal", "z_T = exp[μ_ln + σ_ln Φ⁻¹(F)]", "μ_ln and σ_ln are the mean and sample standard deviation of natural-log positive annual maxima. Φ⁻¹ is the standard-normal quantile at F, computed mathematically, not a rainfall fitting constant. exp converts back to mm. Natural logs here must not be mixed with the base-10 logs used for LP3."],
  ["A11 · Gamma", "z_T = θ G⁻¹(F;k); k = (x̄/s)²; θ = s²/x̄", "x̄ and s come from positive annual-maxima depths. k is dimensionless shape; θ is scale in mm. G⁻¹ is the unit-scale Gamma quantile, numerically inverted at F. These are moment estimates from the sample. G in this expression means a Gamma distribution function, whereas G in LP3 denotes log-space skew."],
  ["A12 · Weibull", "z_T = λ[ln(T)]^(1/k); Γ(1+2/k)/Γ(1+1/k)² = 1+(s/x̄)²; λ = x̄/Γ(1+1/k)", "k is dimensionless shape, solved numerically from the sample coefficient of variation s/x̄; λ is scale in mm. Γ is the mathematical Gamma function, not the Gamma rainfall distribution. Both fitted parameters depend on eligible positive annual maxima. The equation follows from F=1−1/T; T remains the selected return period."],
  ["A13 · Global Sherman representation", "i(t,T) = aTᵐ/(t+b)ⁿ; ln(i)=ln(a)+m ln(T)−n ln(t+b)", "For each trial b, a, m and n are fitted by log-space least squares. A bounded one-dimensional search selects b to minimize squared log residuals on independently supported duration/return-period values when at least three native durations are available. a is a unit-dependent scale; m controls change with return period; n controls decline with duration. b is a nonnegative duration offset in minutes. The implementation searches 0≤b≤the maximum calibrated duration, an explicit numerical bound rather than a literature constant. At least three native durations are required to estimate an offset; otherwise b=0 remains a labelled descriptive fallback. Boundary solutions require review. Derived duration rows are excluded when multiple native durations support calibration. Use minutes and mm/hour. This equation summarizes the IDF surface and may differ from a separate power fit for one T. It is a representation of fitted values, not an independent probability distribution."],
  ["A14 · Nonstationary location and model comparison", "μ(y)=μ₀+μ₁(y−ȳ); μ(x)=μ₀+β₁[(x−x̄)/sₓ]; AICc=2k−2ln(L)+2k(k+1)/(n−k−1)", "y is calendar year and ȳ is the mean eligible year. x is an annual matched covariate; x̄ and sₓ are its sample mean and standard deviation. MLE estimates the intercept, slope, scale and shape; σ and ξ are constant while location varies. A standardized covariate slope β₁ is converted to physical units as β₁/sₓ. AICc uses maximum likelihood L, parameter count k and common sample size n; smaller values are preferred and |ΔAICc|≤2 is treated as inconclusive. Symbols k and n here count parameters/observations, not Weibull shape or Sherman exponent."],
  ["A15 · Trend and diagnostic statistics", "S=Σᵢ<ⱼ sign(Mⱼ−Mᵢ); Sen slope=median[(Mⱼ−Mᵢ)/(yⱼ−yᵢ)]; RMSE=√[Σ(z_fit−z_empirical)²/N]", "M is annual-maxima depth. Mann–Kendall compares all year pairs, applies tie-corrected variance and reports a two-sided p-value against α=0.05; this fixed test threshold differs from the duration exponent α. Sen slope is in mm/year. The p-value is not adjusted for serial correlation. RMSE compares fitted and empirical quantiles using Gringorten non-exceedance plotting positions (r−0.44)/(N+0.12) for ascending rank r. N counts compared points, and 0.44/0.12 are fixed plotting-position constants."],
  ["A16 · Kirpich travel time and flow-path slope", "t_c = 0.0195 L^0.77 S^(−0.385); S=(z_up−z_out)/L; S₁₀–₈₅=(z₈₅−z₁₀)/(0.75L)", "L is flow-path length in metres. S is elevation drop divided by flow-path length, in m/m. For manual entry, divide a percent slope by 100. For example, a 30 m drop over 1,200 m is 0.025 m/m (2.5%) and gives t_c = 18.96 minutes. The coefficient 0.0195 and exponents 0.77 and −0.385 are fixed empirical metric Kirpich constants. The automatic methods derive slope from the selected path and elevation source. z₁₀ and z₈₅ are elevations at 10% and 85% of the flow-path length measured from the outlet. Their separation is 0.75L. Verify catchment applicability before adoption. Rainfall depth at t_c is i(t_c)t_c/60."],
] as const;

export function ReportEquationGuide({ rows, exponent, globalFit, cmip }: {
  rows: ResultRow[]; exponent: number | null; globalFit: ShermanEquationFit | null; cmip: boolean;
}) {
  const fits = PERIODS.flatMap((period) => { const fit = fitPowerEquation(rows, period); return fit ? [fit] : []; });
  const exampleFit = fits.find((fit) => fit.returnPeriodYears === 10) ?? fits[0];
  const duration = exampleFit ? rows.filter((row) => row.returnPeriodYears === exampleFit.returnPeriodYears && row.durationMinutes > 0 && row.durationMinutes <= 1440 && row.intensityMmHr > 0).map((row) => row.durationMinutes).sort((a,b) => Math.abs(a-60)-Math.abs(b-60))[0] : null;
  const intensity = exampleFit && duration ? powerIntensityAtDuration(rows, exampleFit.returnPeriodYears, duration) : null;
  return <>
    <p>Equations below explain the implemented methods. Only the selected source and model contribute to the active results. Symbols are local to each equation: for example, k may mean distribution shape or parameter count. The explanations identify which values are units, published constants, eligibility rules or coefficients fitted from the active record.</p>
    <h3>A.1 Active coefficients and their origin</h3>
    <p>The chart constants are recalculated from the current dataset, selected frequency method and displayed duration points. They are not universal Pakistan constants. The direct intensity calculator uses the full-precision c and p below; labels are rounded for readability. Changing time units changes c. Small differences between fitted p and the algebraic value α−1 can arise because the chart regression uses the rounded IDF output rows.</p>
    <p>{exponent === null
      ? "The selected analysis reports 24-hour return levels. A duration equation requires multiple supported durations."
      : `Where daily power scaling applies, the selected depth exponent α=${exponent.toFixed(3)} gives intensity exponent p=α−1=${(exponent - 1).toFixed(3)}. For independently fitted hourly curves, the Atlas estimates p from the duration-specific return levels.`}</p>
    {fits.length ? <div className="report-table-wrap"><table><caption>Table A-1. Coefficients fitted separately for each return period</caption><thead><tr><th>T (years)</th><th>c</th><th>p</th><th>Log-space R²</th><th>Duration points</th></tr></thead><tbody>{fits.map((fit) => <tr key={fit.returnPeriodYears}><th scope="row">{fit.returnPeriodYears}</th><td>{fit.coefficient.toPrecision(8)}</td><td>{fit.exponent.toPrecision(8)}</td><td>{fit.rSquared.toFixed(6)}</td><td>{fit.sampleSize}</td></tr>)}</tbody></table></div> : <p className="report-note">No power coefficients are estimated: at least two supported durations for a return period are required. An imported 24-hour-only summary cannot supply a duration equation.</p>}
    {exampleFit && duration && intensity !== null && <div className="report-decision"><h3>Worked example from the active curve</h3><ol><li>Select T={exampleFit.returnPeriodYears} years and t={duration} minutes, within the fitted duration range.</li><li>Read c={exampleFit.coefficient.toPrecision(8)} and p={exampleFit.exponent.toPrecision(8)} from the fitted row above.</li><li>Substitute: i={exampleFit.coefficient.toPrecision(8)} × {duration}^({exampleFit.exponent.toPrecision(8)}) = {intensity.toFixed(3)} mm/hour.</li><li>Convert to depth: P={intensity.toFixed(3)} × {duration}/60 = {(intensity*duration/60).toFixed(3)} mm.</li></ol><p>Displayed intermediate numbers are rounded. The calculator evaluates full-precision coefficients. The result is a trendline estimate; the underlying IDF table remains the source of fitted return levels.</p></div>}
    <p><strong>Global Sherman constants:</strong> {globalFit ? `a=${globalFit.a.toPrecision(8)}, m=${globalFit.m.toPrecision(8)}, n=${globalFit.n.toPrecision(8)}, b=${globalFit.b.toPrecision(8)} minutes (${globalFit.offsetStatus}); fitted from ${globalFit.sampleSize} calibration points; log-space R²=${globalFit.rSquared.toFixed(6)}.` : "Not estimated for the current selection; multiple durations and return periods are required."} These are different coefficients from each single-return-period power equation.</p>
    <div className="report-decision">
      <h3>Literature basis and calibration limits</h3>
      <p>{shermanCalibrationNote(globalFit)}</p>
      <p>The supported family is i=aTᵐ/(t+b)ⁿ. This website’s bounded profile search and log-space objective are disclosed implementation choices. The papers support use and calibration of this family; they do not prescribe the Atlas coefficients or establish Pakistan-specific validation. The implementation does not reproduce the 2025 paper’s IDF-GtzLo algorithm.</p>
      <ol>{IDF_LITERATURE.map((paper) => <li key={paper.url}><strong>{paper.label}.</strong> <a href={paper.url}>{paper.title}</a>. {paper.finding}</li>)}</ol>
    </div>
    {globalFit && <div className="report-decision"><h3>Worked example using the Sherman equation</h3><p>Choose T={Math.min(globalFit.maxReturnPeriod,Math.max(globalFit.minReturnPeriod,10))} years and t={Math.min(globalFit.maxDuration,Math.max(globalFit.minDuration,60))} minutes, within the calibrated ranges. Substitute the a, m, b and n values above into i=aTᵐ/(t+b)ⁿ. The full-precision result is {shermanIntensity(globalFit,Math.min(globalFit.maxDuration,Math.max(globalFit.minDuration,60)),Math.min(globalFit.maxReturnPeriod,Math.max(globalFit.minReturnPeriod,10)))?.toFixed(3)} mm/hour. The Sherman and return-period power equations can give different estimates because their coefficients are fitted across different sets of points.</p></div>}
    <h3>A.2 Equation-by-equation explanation</h3>
    {EQUATIONS.map(([title, equation, explanation]) => <article className="equation-explanation" key={title}><h3>{title}</h3><p><code>{equation}</code></p><p>{explanation}</p></article>)}
    {cmip && <article className="equation-explanation"><h3>A17 · Climate correction and ensemble</h3><p><code>pr_mm/day = pr_kg/m²/s × 86400; P_corrected = Q_ref,h(u) × P_model,f/Q_model,h(u); Q_ensemble(T)=medianₘ[Qₘ(T)]</code></p><p>86400 is seconds per day; 1 kg/m² of liquid water equals 1 mm. This conversion applies only to flux units, not values already supplied as daily depth. For monthly multiplicative QDM, u is the future empirical quantile probability and Q_ref,h and Q_model,h are historical reference and model quantiles for the same month. Ratios are computed from data with the implemented wet-value/denominator safeguards, not selected as arbitrary multipliers. The correction uses the 1985–2014 baseline and is applied before annual-maxima extraction and fitting. The active duration-scaling setting determines whether the Atlas derives shorter durations from 24-hour estimates. Each model m is fitted separately. Median, P10 and P90 are calculated across model return levels, not pooled model-years. Imported corrected summaries preserve the workbook’s stated correction and caveats; the Atlas does not reconstruct daily corrections from those summaries.</p></article>}
    <article className="equation-explanation"><h3>A18 · Bootstrap intervals</h3><p>For a 95% interval, the workflow repeatedly resamples eligible annual maxima, refits the selected model and takes the 2.5th and 97.5th percentiles of the resulting estimates. Stationary return-level intervals use 200 resamples. Nonstationary return-level intervals use up to 80 refits of resampled year–maximum pairs. The separate covariate comparison uses a moving-block bootstrap for its slope interval. The 95%, 2.5% and 97.5% values define the reporting interval; they are not rainfall constants. Resampling describes uncertainty conditional on the sample and model, and excludes unmodelled provider, scenario and structural errors.</p></article>
  </>;
}

export function ReportSteps({ imported, hourly, source, adjustment, durationBasis, method, nonstationary }: {
  imported: boolean;
  hourly: boolean;
  source: string;
  adjustment: string;
  durationBasis: string;
  method: string;
  nonstationary: boolean;
}) {
  const steps = imported ? [
    ["Identify the supplied results", "Read location, scenario, period, reference and model/member labels from the corrected workbook. The inputs are model-specific return levels and their metadata."],
    ["Validate the workbook", "Check coordinates, labels, common return periods, at least three model curves, increasing return levels and depth/intensity consistency. Retain the validation status and caveats."],
    ["Summarize models", "Reconcile any supplied ensemble table against the model-specific 24-hour return levels, then calculate P10, median and P90 across models."],
    ["Report the estimates and their duration basis", durationBasis],
  ] : [
    ["Identify and read the source", `Use ${source}. Confirm location, native interval, units, timestamps, date range and actual retrieval/import success.`],
    ["Check and prepare rainfall depths", `Reconcile duplicate dates, screen invalid depths and count gaps. Preserve valid zero rainfall. ${adjustment}`],
    ["Retain eligible years", "Compare accepted and expected intervals using the rainfall calendar. The annual-maxima screen requires 90% coverage. The mean annual depth uses complete-year totals."],
    ["Extract annual maxima", hourly ? "Build rolling totals over 1, 2, 3, 6, 12 and 24 consecutive hours. Retain one maximum per eligible year and duration." : "Retain the largest eligible daily or daily-equivalent depth in each year. That sample supports the 24-hour frequency analysis."],
    ["Fit the selected frequency model", nonstationary
      ? `Use ${method} with at least 20 eligible annual maxima. Report the reference year or covariate value and review the fit diagnostics.`
      : `Use ${method} with at least eight eligible annual maxima for the fitted duration. Compare fit error, tail behavior and bootstrap uncertainty.`],
    ["Calculate return levels and duration curves", `Evaluate the fitted distribution at F=1−1/T for a return period of T years. ${durationBasis}`],
    ["Calculate intensity and check the equation", "Use i=60P/t with depth P in mm and duration t in minutes, then divide by 25.4 for in/hr. When supported, the calculator fits an equation to the IDF points. Appendix A gives the coefficients and calibration domain."],
    ["Review and export the output", "Inspect fit diagnostics, trend, uncertainty and method sensitivity. Export the report with the Excel workbook, source metadata and source file, then obtain independent review for design use."],
  ];
  return <>
    <h3>Methodology flowchart</h3>
    <figure className="report-methodology-figure">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/idf-methodology-flowchart.png" width={1917} height={2160}
        alt="Observed gauge, online rainfall and daily CMIP6 paths converge on record eligibility, annual maxima, frequency fitting, intensity calculation and export." />
      <figcaption>Data preparation depends on the selected rainfall source. The steps below describe this analysis.</figcaption>
    </figure>
    <div id="report-calculation-steps">
      <h3>From input to reported intensity: step by step</h3>
      <ol className="methodology-steps">{steps.map(([title, detail]) => <li key={title}><strong>{title}.</strong> {detail}</li>)}</ol>
    </div>
  </>;
}
