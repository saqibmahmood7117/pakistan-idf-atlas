import { ATLAS_NAME } from "./atlas-brand.ts";

/** Browser-only report export. Loaded on demand so Word code stays out of initial rendering. */
export function escapeReportText(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]!);
}

export function reportFileStem(value: string): string {
  return value.normalize("NFKC").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100) || "precipitation";
}

async function readMethodologyFigure(image: HTMLImageElement): Promise<Blob | null> {
  try {
    const response = await fetch(image.src);
    if (!response.ok) return null;
    const png = await response.blob();
    return png.type === "image/png" ? png : null;
  } catch {
    return null;
  }
}

/** Include the flowchart in an HTML report opened from disk. */
export async function embedReportFigures(root: HTMLElement): Promise<void> {
  for (const image of root.querySelectorAll<HTMLImageElement>(".report-methodology-figure img")) {
    const png = await readMethodologyFigure(image);
    if (!png) {
      const description = root.ownerDocument.createElement("p");
      description.textContent = image.alt;
      image.replaceWith(description);
      continue;
    }
    image.src = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(png);
    });
  }
}

export const REPORT_LAYOUT_CSS = `
@page{size:A4;margin:18mm 15mm;@top-left{content:"${ATLAS_NAME.toUpperCase()} / TECHNICAL ASSESSMENT";font:7pt Arial,sans-serif;color:#607681}@bottom-left{content:"Source, method and limitations form part of this assessment";font:7pt Arial,sans-serif;color:#607681}}
.report{font-family:Arial,Helvetica,sans-serif}.report p,.report li{font-size:10.5pt;line-height:1.6}
.report h1{letter-spacing:-.025em}.report h2{font-size:19pt}.report h3{font-size:13pt}
.equation-explanation{padding:12px 0;border-bottom:1px solid #d9e3e5}.equation-explanation code{font:10pt/1.6 Georgia,serif;overflow-wrap:anywhere}.equation-help{margin-top:14px;color:#405966;font-size:12px;line-height:1.6}.equation-help summary{cursor:pointer;color:#0f766e;font-weight:700}.report td{text-align:left;overflow-wrap:anywhere}.report-idf-table td{text-align:right;font-variant-numeric:tabular-nums}
.report tbody tr:nth-child(even){background:#f4f8fa}.report thead{background:#e8f2f3}
.report thead th{color:#173b5c}.report-decision{padding:18px 22px;border:1px solid #b9d2d6;background:#f3f8fa;border-radius:8px;margin:20px 0}
.report-decision h3{margin-top:0}.report-decision dl{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:0}
.report-decision dt{font-size:9pt;font-weight:bold;color:#0f766e}.report-decision dd{margin:4px 0;font-size:10pt;line-height:1.5}
.report-findings-facts{display:grid;grid-template-columns:1fr 1fr;gap:12px 20px;padding:16px 20px;background:#f3f8fa;border:1px solid #b9d2d6;border-radius:8px}
.report-findings-facts dt{font-size:9pt;font-weight:700;color:#0f766e}.report-findings-facts dd{margin:4px 0 0;overflow-wrap:anywhere}
.report-key-results td{text-align:right;font-variant-numeric:tabular-nums}.report-key-results th[scope="row"]{color:#173b5c}
.report-download-panel{max-width:1000px;margin:32px auto -30px;padding:20px 24px;border:1px solid #cbdadd;border-radius:12px;background:#fff}
.report-download-panel h2{margin:0 0 8px}.report-download-panel p{color:#405966;line-height:1.5}.report-actions a{background:#0f766e;color:#fff;padding:9px 13px;border-radius:8px;font-size:13px;font-weight:700;text-decoration:none}
.report-download-panel{scroll-margin-top:6rem}.report-download-grid{display:grid;grid-template-columns:1fr 1fr;gap:1.5rem;margin-top:1rem}
.report-download-grid>div{min-width:0;padding:1rem;border:1px solid #d9e3e5;border-radius:8px;background:#f7fbfb}
.report-download-grid h3{margin:0;color:#173b5c}.report-download-grid p{margin:.5rem 0 .75rem}
.report-document-links{display:flex;flex-wrap:wrap;gap:.5rem 1rem}.report-document-links a,.report-methodology-link{color:#0b635f;font-size:.92rem;font-weight:700;text-underline-offset:.2em}
.report-methodology-link{display:inline-block;margin-top:.6rem}
.report-methodology-figure{max-width:40rem;margin:1rem auto 1.5rem;padding:.75rem;border:1px solid #d9e3e5;border-radius:8px}
.report-methodology-figure img{display:block;width:100%;height:auto}.report-methodology-figure figcaption{margin:.5rem .25rem 0;color:#526c78;font-size:.88em}
@media(max-width:700px){.single-duration-scroll,.report-table-wrap{overflow-x:auto}.single-duration-scroll>svg{min-width:620px}.report-decision dl,.report-findings-facts,.report-download-grid{grid-template-columns:1fr}.report-cover h1{font-size:25pt}}
@media print{
  .single-duration-scroll{overflow:visible}.single-duration-scroll>svg{min-width:0!important}
  .equation-explanation{break-inside:avoid}
  .print-header,.print-footer{display:none!important}
  .report-cover{box-sizing:border-box;height:245mm;min-height:0!important;padding:12mm!important;overflow:visible}
  .report-cover h1{font-size:24pt}.report-cover-subtitle{font-size:11pt!important}.document-control{margin-top:5mm}
  .document-control div{padding:2mm 0}.document-control dd{font-size:9pt;overflow-wrap:anywhere}
  .report p,.report li{font-size:9.5pt;line-height:1.5}.report h2{font-size:17pt}.report h3{font-size:12pt}
  .report thead{display:table-header-group}.report table{table-layout:fixed;width:100%;min-width:0!important}
  .report th,.report td{overflow-wrap:anywhere;font-size:7.5pt}.report-source-table th{white-space:normal!important}
  .report-download-panel{display:none!important}.report-decision{break-inside:avoid;padding:4mm}
  .report-findings-facts{break-inside:avoid;padding:4mm}.report-findings-facts dd{font-size:9pt}
  .report-chart .chart-interaction-controls,.report-chart .chart-hover-readout{display:none!important}
  .report-chart svg{display:block;width:100%;height:auto}.report-chart{break-inside:avoid}
  .report-methodology-figure{break-inside:avoid;border:0;padding:0;margin:3mm auto 4mm}
  .report-methodology-figure img{width:auto;max-width:100%;max-height:192mm;margin:0 auto}
  .report-contents{break-after:page}.report-actions{display:none!important}
}`;

export async function buildWordReport(root: HTMLElement, title: string): Promise<Blob> {
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, HeadingLevel,
    WidthType, Header, Footer, PageNumber, ImageRun, AlignmentType, ExternalHyperlink } = await import("docx");
  type Block = InstanceType<typeof Paragraph> | InstanceType<typeof Table>;
  type Run = InstanceType<typeof TextRun> | InstanceType<typeof ExternalHyperlink>;
  const text = (node: Element) => (node.textContent ?? "").replace(/\s+/g, " ").trim();
  const paragraph = (value: string, options = {}) => new Paragraph({
    children: [new TextRun(value)], spacing: { after: 120 }, ...options,
  });
  function runs(node: Node, bold = false): Run[] {
    if (node.nodeType === 3) return [new TextRun({ text: (node.textContent ?? "").replace(/\s+/g, " "), bold })];
    if (node.nodeType !== 1) return [];
    const element = node as Element;
    const href = element.tagName === "A" ? element.getAttribute("href") : null;
    if (href && /^https?:\/\//i.test(href)) {
      return [new ExternalHyperlink({ link: href, children: [new TextRun({ text: text(element), style: "Hyperlink" })] })];
    }
    return Array.from(node.childNodes).flatMap(child => runs(child, bold || element.matches("strong,b")));
  }
  async function walk(element: Element): Promise<Block[]> {
    if (element.matches(".report-actions,.print-header,.print-footer,.report-brand-mark,.chart-interaction-controls,.chart-hover-readout")) return [];
    if (element.matches(".report-methodology-figure img")) {
      const image = element as HTMLImageElement;
      const png = await readMethodologyFigure(image);
      if (!png) return [paragraph(image.alt)];
      const width = 500;
      return [new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, children: [new ImageRun({
        type: "png",
        data: new Uint8Array(await png.arrayBuffer()),
        transformation: { width, height: Math.round(width * Number(image.getAttribute("height")) / Number(image.getAttribute("width"))) },
        altText: { name: "Methodology flowchart", title: "Methodology flowchart", description: image.alt },
      })] })];
    }
    if (element.tagName === "svg") {
      const svg = element as SVGSVGElement;
      const viewBox = svg.viewBox.baseVal;
      const width = viewBox.width || 900, height = viewBox.height || 500;
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }));
      try {
        const image = new Image(); image.src = url; await image.decode();
        const canvas = document.createElement("canvas"); canvas.width = width * 2; canvas.height = height * 2;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Chart rendering is unavailable in this browser.");
        context.fillStyle = "white"; context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Chart conversion failed.")), "image/png"));
        return [new Paragraph({ children: [new ImageRun({ type: "png", data: new Uint8Array(await png.arrayBuffer()), transformation: { width: 600, height: Math.round(600 * height / width) } })] })];
      } finally { URL.revokeObjectURL(url); }
    }
    if (element.tagName === "TABLE") {
      const table = element as HTMLTableElement;
      return [ ...(table.caption ? [paragraph(text(table.caption), { keepNext: true })] : []),
        new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: Array.from(table.rows, (row) => new TableRow({
          tableHeader: row.parentElement?.tagName === "THEAD", cantSplit: true,
          children: Array.from(row.cells, (cell) => new TableCell({
            columnSpan: cell.colSpan, rowSpan: cell.rowSpan,
            shading: cell.tagName === "TH" ? { fill: "E8F2F3" } : undefined,
            children: [paragraph(text(cell), { children: [new TextRun({ text: text(cell), bold: cell.tagName === "TH", size: 17 })], spacing: { after: 60 } })],
          })),
        })) }),
      ];
    }
    if (/^H[1-3]$/.test(element.tagName)) {
      const heading = { H1: HeadingLevel.HEADING_1, H2: HeadingLevel.HEADING_2, H3: HeadingLevel.HEADING_3 }[element.tagName];
      return [paragraph(text(element), { heading, keepNext: true })];
    }
    if (element.tagName === "LI" && !element.querySelector("table")) {
      const previousItems = Array.from(element.parentElement?.children ?? []).indexOf(element);
      const listOptions = element.parentElement?.tagName === "OL"
        ? { indent: { left: 240 }, children: [new TextRun(`${previousItems + 1}. `), ...runs(element)] }
        : { bullet: { level: 0 }, children: runs(element) };
      return [paragraph("", listOptions)];
    }
    if (["P", "FIGCAPTION", "DT", "DD"].includes(element.tagName)) {
      return [paragraph("", { children: runs(element, element.tagName === "DT"), keepNext: element.tagName === "DT" })];
    }
    if (!element.children.length) return text(element) ? [paragraph(text(element))] : [];
    const blocks: Block[] = [];
    if (element.matches(".report-contents,.section-break,#report-executive")) blocks.push(new Paragraph({ pageBreakBefore: true, spacing: { after: 0 } }));
    for (const child of Array.from(element.children)) blocks.push(...await walk(child));
    return blocks;
  }
  const children = await walk(root);
  return Packer.toBlob(new Document({
    title, creator: ATLAS_NAME, description: "Technical analysis record generated from the active Atlas selection",
    styles: { default: {
      document: { run: { font: "Calibri", size: 21, color: "263E4A" }, paragraph: { spacing: { line: 280 } } },
      heading1: { run: { font: "Calibri", bold: true, size: 44, color: "173B5C" } },
      heading2: { run: { font: "Calibri", bold: true, size: 32, color: "173B5C" } },
      heading3: { run: { font: "Calibri", bold: true, size: 25, color: "0F766E" } },
    } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1020, bottom: 1020, left: 850, right: 850 } } },
      headers: { default: new Header({ children: [paragraph(`${ATLAS_NAME.toUpperCase()}  /  TECHNICAL REPORT`)] }) },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES] })] })] }) }, children,
    }],
  }));
}
