// PDF export for lists and reports. Everything runs in the browser; the PDF library and the
// font (DejaVu Sans, which has the naira sign) are only downloaded the first time someone exports.
import { createClient } from "@/lib/supabase/client";
import { ensureWorkspace } from "@/lib/workspace";

const BRAND = [109, 91, 208];
const INK = [17, 24, 39];
const MUTED = [107, 114, 128];
let fontsPromise = null;

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer); let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function loadFonts() {
  fontsPromise ||= Promise.all(["/fonts/flowbase-pdf-regular.ttf", "/fonts/flowbase-pdf-bold.ttf"].map((url) =>
    fetch(url).then((r) => { if (!r.ok) throw new Error("font"); return r.arrayBuffer(); }).then(toBase64)))
    .catch((error) => { fontsPromise = null; throw error; });
  return fontsPromise;
}

async function workspaceName() {
  try {
    const id = await ensureWorkspace();
    const { data } = await createClient().from("workspaces").select("name").eq("id", id).maybeSingle();
    return data?.name || "";
  } catch { return ""; }
}

/** "2026-12-12" or an ISO time → "12 Dec 2026". Anything else is returned as it is. */
export function pdfDate(value) {
  if (!value) return "";
  const text = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T12:00:00`) : new Date(text);
  return Number.isNaN(date.getTime()) ? text : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export const pdfFileName = (base) => `${String(base || "flowbase").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${new Date().toISOString().slice(0, 10)}.pdf`;

/**
 * Build and download a PDF.
 *   title      e.g. "Leads"
 *   subtitle   one line under the title (what is included)
 *   filters    [{ label, value }] shown as a line of active filters
 *   summary    [{ label, value }] shown as boxes at the top
 *   sections   [{ title, columns: [..], rows: [[..]], foot?: [..], note? }]
 *   landscape  wide tables
 */
export async function downloadPdf({ title, subtitle = "", filters = [], summary = [], sections = [], landscape = false, fileName }) {
  const [{ jsPDF }, autoTableModule, fonts, workspace] = await Promise.all([
    import("jspdf"), import("jspdf-autotable"), loadFonts(), workspaceName(),
  ]);
  const autoTable = autoTableModule.default || autoTableModule.autoTable;
  const doc = new jsPDF({ orientation: landscape ? "landscape" : "portrait", unit: "pt", format: "a4" });
  doc.addFileToVFS("fb-regular.ttf", fonts[0]); doc.addFont("fb-regular.ttf", "FB", "normal");
  doc.addFileToVFS("fb-bold.ttf", fonts[1]); doc.addFont("fb-bold.ttf", "FB", "bold");
  doc.setFont("FB", "normal");
  doc.setProperties({ title: `${title}${workspace ? ` – ${workspace}` : ""}`, creator: "Flowbase" });

  const width = doc.internal.pageSize.getWidth();
  const margin = 40;
  const generated = new Date().toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  // header
  doc.setFillColor(...BRAND); doc.rect(0, 0, width, 6, "F");
  doc.setFont("FB", "bold"); doc.setFontSize(9); doc.setTextColor(...BRAND); doc.text("FLOWBASE", margin, 30);
  doc.setFont("FB", "normal"); doc.setTextColor(...MUTED);
  doc.text(`${workspace ? `${workspace} · ` : ""}Generated ${generated}`, width - margin, 30, { align: "right" });
  doc.setFont("FB", "bold"); doc.setFontSize(20); doc.setTextColor(...INK); doc.text(title, margin, 58);
  let y = 58;
  if (subtitle) { doc.setFont("FB", "normal"); doc.setFontSize(10); doc.setTextColor(...MUTED); y += 18; doc.text(doc.splitTextToSize(subtitle, width - margin * 2), margin, y); }
  const activeFilters = filters.filter((f) => f.value !== undefined && f.value !== null && f.value !== "");
  if (activeFilters.length) {
    y += 16; doc.setFontSize(9); doc.setTextColor(...MUTED);
    const line = doc.splitTextToSize(activeFilters.map((f) => `${f.label}: ${f.value}`).join("   ·   "), width - margin * 2);
    doc.text(line, margin, y); y += (line.length - 1) * 11;
  }

  // summary boxes
  if (summary.length) {
    y += 16;
    const perRow = Math.min(summary.length, landscape ? 5 : 4);
    const gap = 8; const boxW = (width - margin * 2 - gap * (perRow - 1)) / perRow; const boxH = 46;
    summary.forEach((item, i) => {
      const col = i % perRow; const row = Math.floor(i / perRow);
      const x = margin + col * (boxW + gap); const top = y + row * (boxH + gap);
      doc.setFillColor(246, 245, 252); doc.setDrawColor(226, 222, 245); doc.roundedRect(x, top, boxW, boxH, 5, 5, "FD");
      doc.setFont("FB", "normal"); doc.setFontSize(7.5); doc.setTextColor(...MUTED); doc.text(String(item.label).toUpperCase(), x + 9, top + 15);
      doc.setFont("FB", "bold"); doc.setFontSize(13); doc.setTextColor(...INK);
      doc.text(doc.splitTextToSize(String(item.value ?? ""), boxW - 18)[0], x + 9, top + 34);
    });
    y += Math.ceil(summary.length / perRow) * (boxH + gap) - gap;
  }

  // tables
  y += 10;
  sections.forEach((section) => {
    if (y > doc.internal.pageSize.getHeight() - 120) { doc.addPage(); y = 40; }
    y += 18;
    doc.setFont("FB", "bold"); doc.setFontSize(12); doc.setTextColor(...INK); doc.text(section.title, margin, y);
    if (section.note) { doc.setFont("FB", "normal"); doc.setFontSize(8.5); doc.setTextColor(...MUTED); y += 13; doc.text(section.note, margin, y); }
    const rows = section.rows.length ? section.rows : [[{ content: "Nothing to show for these filters.", colSpan: section.columns.length, styles: { textColor: MUTED, fontStyle: "normal" } }]];
    autoTable(doc, {
      startY: y + 8, head: section.hideHead ? undefined : [section.columns], showHead: section.hideHead ? "never" : "everyPage", body: rows, foot: section.foot ? [section.foot] : undefined,
      margin: { left: margin, right: margin }, theme: "grid",
      styles: { font: "FB", fontStyle: "normal", fontSize: 8.5, cellPadding: 5, textColor: INK, lineColor: [229, 231, 235], lineWidth: 0.5, overflow: "linebreak", valign: "top" },
      headStyles: { font: "FB", fontStyle: "bold", fillColor: BRAND, textColor: 255 },
      footStyles: { font: "FB", fontStyle: "bold", fillColor: [243, 244, 246], textColor: INK },
      alternateRowStyles: { fillColor: [250, 250, 253] },
      columnStyles: section.columnStyles || {},
      showFoot: "lastPage",
    });
    y = doc.lastAutoTable.finalY + 6;
  });

  // page numbers
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page); doc.setFont("FB", "normal"); doc.setFontSize(8); doc.setTextColor(...MUTED);
    const height = doc.internal.pageSize.getHeight();
    doc.text(`${title}${workspace ? ` · ${workspace}` : ""}`, margin, height - 20);
    doc.text(`Page ${page} of ${pages}`, width - margin, height - 20, { align: "right" });
  }

  doc.save(fileName || pdfFileName(title));
  return { pages };
}
