// Reading a spreadsheet or phone-contacts file into Flowbase leads.
// Accepts .csv (Excel, Google Sheets, Google Contacts, Outlook exports), .xlsx and .vcf (phone contacts).

import { phoneKey } from "@/lib/phone";

export const MAX_IMPORT_ROWS = 2000;

export const IMPORT_FIELDS = [
  { key: "name", label: "Name (person or business)" },
  { key: "contactName", label: "Contact person" },
  { key: "firstName", label: "First name" },
  { key: "lastName", label: "Last name" },
  { key: "phone", label: "Phone / WhatsApp" },
  { key: "email", label: "Email" },
  { key: "service", label: "What they want" },
  { key: "value", label: "Estimated value" },
  { key: "source", label: "Source" },
  { key: "followUpDate", label: "Follow-up date" },
  { key: "address", label: "Address" },
  { key: "industry", label: "Industry" },
  { key: "notes", label: "Notes" },
];

// Header words for each field, best first. A header that says "label" or "type" is never a value column.
const HINTS = {
  name: ["business name", "company name", "organization name", "organisation name", "business", "company", "organization", "organisation", "customer name", "client name", "customer", "client", "full name", "display name", "name"],
  contactName: ["contact person", "contact name", "contact"],
  firstName: ["first name", "given name", "firstname"],
  lastName: ["last name", "surname", "family name", "lastname"],
  phone: ["whatsapp", "phone number", "mobile phone", "mobile", "phone 1 - value", "phone", "telephone", "tel", "cell", "gsm", "number"],
  email: ["e-mail 1 - value", "email address", "email", "e-mail", "mail"],
  service: ["what they want", "service", "interest", "interested in", "product", "need", "requirement"],
  value: ["estimated value", "deal value", "value", "budget", "amount", "price"],
  source: ["lead source", "source", "channel", "how they found us"],
  followUpDate: ["follow-up date", "follow up date", "next follow up", "follow-up", "follow up", "next contact"],
  address: ["address 1 - formatted", "address", "location", "city", "area"],
  industry: ["industry", "sector", "category"],
  notes: ["notes", "note", "comments", "comment", "remarks", "description"],
};
const NOT_VALUE = /\b(label|type)\b/;

const SOURCES = ["Website", "Instagram", "TikTok", "LinkedIn", "Facebook", "WhatsApp", "Email", "Phone", "Referral", "Event", "Other"];

const cleanHeader = (text) => String(text ?? "").replace(/^\uFEFF/, "").replace(/[_*]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

// ---------------------------------------------------------------- reading files

export function parseCsv(text) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const firstLine = source.split(/\r?\n/, 1)[0] || "";
  const delimiter = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
}

function decodeQuotedPrintable(text) {
  const bytes = [];
  const raw = text.replace(/=\r?\n/g, "");
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === "=" && /^[0-9A-F]{2}$/i.test(raw.slice(i + 1, i + 3))) { bytes.push(parseInt(raw.slice(i + 1, i + 3), 16)); i += 2; }
    else bytes.push(...new TextEncoder().encode(raw[i]));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

// Phone contacts (.vcf from Android, iPhone, Google or Outlook) → rows with simple headers.
export function parseVcf(text) {
  const lines = String(text || "").replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").replace(/=\r?\n/g, "=\n").split(/\r?\n/);
  const rows = [["Contact name", "Company", "Phone", "Email", "Address", "Notes"]];
  let card = null;
  for (let index = 0; index < lines.length; index += 1) {
    let line = lines[index];
    // quoted-printable values can continue on the next lines with a trailing "="
    while (/ENCODING=QUOTED-PRINTABLE/i.test(line) && line.endsWith("=") && index + 1 < lines.length) { line = line.slice(0, -1) + lines[index + 1]; index += 1; }
    if (/^BEGIN:VCARD/i.test(line)) { card = { name: "", company: "", phones: [], emails: [], address: "", notes: "", n: "" }; continue; }
    if (/^END:VCARD/i.test(line)) {
      if (card) {
        const name = card.name || card.n;
        if (name || card.phones.length || card.emails.length || card.company) rows.push([name, card.company, card.phones[0] || "", card.emails[0] || "", card.address, card.notes]);
      }
      card = null; continue;
    }
    if (!card) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const head = line.slice(0, colon);
    let value = line.slice(colon + 1);
    if (/ENCODING=QUOTED-PRINTABLE/i.test(head)) value = decodeQuotedPrintable(value);
    value = value.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
    const prop = head.split(";")[0].split(".").pop().toUpperCase();
    if (prop === "FN") card.name = value;
    else if (prop === "N") card.n = value.split(";").slice(0, 3).reverse().filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    else if (prop === "ORG") card.company = value.split(";").filter(Boolean).join(" ");
    else if (prop === "TEL" && value) card.phones.push(value);
    else if (prop === "EMAIL" && value) card.emails.push(value);
    else if (prop === "ADR" && !card.address) card.address = value.split(";").filter(Boolean).join(", ");
    else if (prop === "NOTE") card.notes = value;
  }
  return rows;
}

const cellText = (value) => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  return String(value).trim();
};

export async function readImportFile(file) {
  const name = String(file?.name || "").toLowerCase();
  if (name.endsWith(".xlsx")) {
    const { readSheet } = await import("read-excel-file/browser");
    const rows = await readSheet(file);
    return rows.map((row) => row.map(cellText)).filter((row) => row.some(Boolean));
  }
  if (name.endsWith(".xls")) throw new Error("This is an old Excel file (.xls). In Excel, choose File → Save As → Excel Workbook (.xlsx) or CSV, then upload that.");
  const text = await file.text();
  if (name.endsWith(".vcf") || /^\s*BEGIN:VCARD/i.test(text)) return parseVcf(text);
  if (name.endsWith(".csv") || name.endsWith(".txt") || name.endsWith(".tsv") || !name.includes(".")) return parseCsv(text);
  throw new Error("Upload a .csv, .xlsx (Excel) or .vcf (phone contacts) file.");
}

// ---------------------------------------------------------------- matching columns

export function guessMapping(headers) {
  const cleaned = headers.map(cleanHeader);
  const mapping = {};
  const used = new Set();
  const candidates = [];
  Object.entries(HINTS).forEach(([field, hints]) => {
    cleaned.forEach((header, column) => {
      if (!header || NOT_VALUE.test(header)) return;
      hints.forEach((hint, rank) => {
        const exact = header === hint;
        const contains = !exact && (header.includes(hint) && (hint.length > 3 || header.split(/[^a-z0-9]+/).includes(hint)));
        if (exact || contains) candidates.push({ field, column, score: (exact ? 0 : 100) + rank });
      });
    });
  });
  candidates.sort((a, b) => a.score - b.score).forEach(({ field, column }) => {
    if (mapping[field] !== undefined || used.has(column)) return;
    mapping[field] = column;
    used.add(column);
  });
  // "Company" took the name slot: a separate "Name" column is then the contact person.
  if (mapping.contactName === undefined) {
    const personColumn = cleaned.findIndex((header, column) => !used.has(column) && ["name", "full name", "display name", "customer name", "client name"].includes(header));
    if (personColumn >= 0) mapping.contactName = personColumn;
  }
  return mapping;
}

// Does the first row look like column names rather than a person?
export function looksLikeHeaders(row) {
  const cells = (row || []).map(cleanHeader).filter(Boolean);
  if (!cells.length) return false;
  const known = cells.filter((cell) => Object.values(HINTS).some((hints) => hints.some((hint) => cell === hint || cell.includes(hint))));
  const hasDigits = cells.some((cell) => /\d{6,}/.test(cell.replace(/\D/g, "")) || cell.includes("@"));
  return known.length >= 1 && !hasDigits;
}

// ---------------------------------------------------------------- turning rows into leads

export function parseAmount(raw) {
  const text = String(raw ?? "").toLowerCase().replace(/[₦$£€,\s]|ngn|naira/g, "");
  const match = text.match(/^(\d+(?:\.\d+)?)(k|m)?$/);
  if (!match) return 0;
  const number = Number(match[1]) * (match[2] === "k" ? 1000 : match[2] === "m" ? 1000000 : 1);
  return Number.isFinite(number) ? number : 0;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n) => String(n).padStart(2, "0");
const validDate = (y, m, d) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : "";
};

// Dates as people type them in Nigeria: 2027-01-05, 05/01/2027 (day first), 5 Jan 2027, Jan 5, 2027.
export function parseDate(raw) {
  const text = String(raw ?? "").trim().toLowerCase();
  if (!text) return "";
  let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return validDate(+m[1], +m[2], +m[3]);
  m = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) { const year = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return validDate(year, +m[2], +m[1]) || validDate(year, +m[1], +m[2]); }
  m = text.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})$/);
  if (m && MONTHS.includes(m[2])) return validDate(+m[3], MONTHS.indexOf(m[2]) + 1, +m[1]);
  m = text.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/);
  if (m && MONTHS.includes(m[1])) return validDate(+m[3], MONTHS.indexOf(m[1]) + 1, +m[2]);
  return "";
}

function matchSource(raw) {
  const text = String(raw || "").trim();
  if (!text) return { source: "Other", sourceDetail: "" };
  const lower = text.toLowerCase();
  const found = SOURCES.find((item) => lower === item.toLowerCase())
    || (lower.includes("insta") && "Instagram") || (lower.includes("whatsapp") && "WhatsApp") || (lower.includes("facebook") || lower === "fb" ? "Facebook" : "")
    || (lower.includes("referr") || lower.includes("referred") ? "Referral" : "") || (lower.includes("site") || lower.includes("web") ? "Website" : "")
    || (lower.includes("call") ? "Phone" : "") || (lower.includes("tiktok") ? "TikTok" : "") || (lower.includes("linkedin") ? "LinkedIn" : "");
  return found ? { source: found, sourceDetail: found.toLowerCase() === lower ? "" : text } : { source: "Other", sourceDetail: text };
}

// rows: data rows (no header row). mapping: field → column index. existing: records already in Flowbase.
export function buildImport(rows, mapping, existing = []) {
  const get = (row, field) => (mapping[field] === undefined || mapping[field] === "" ? "" : cellText(row[mapping[field]]));
  const seenPhones = new Set(existing.map((record) => phoneKey(record.phone)).filter((key) => key.length >= 7));
  const seenEmails = new Set(existing.map((record) => String(record.email || "").trim().toLowerCase()).filter(Boolean));
  const seenNames = new Set(existing.filter((record) => !record.phone && !record.email).map((record) => String(record.name || "").trim().toLowerCase()).filter(Boolean));

  const ready = [];
  const duplicates = [];
  const empty = [];
  rows.slice(0, MAX_IMPORT_ROWS).forEach((row, index) => {
    const person = [get(row, "firstName"), get(row, "lastName")].filter(Boolean).join(" ");
    const contactName = get(row, "contactName") || (get(row, "name") && person ? person : "");
    // Excel drops the leading 0 from numbers saved as numbers: 8031234567 → 08031234567
    const rawPhone = get(row, "phone");
    const phone = /^[789]\d{9}$/.test(rawPhone) ? `0${rawPhone}` : rawPhone;
    const email = get(row, "email").toLowerCase();
    const name = get(row, "name") || person || contactName || phone || email;
    if (!name || (!get(row, "name") && !person && !contactName && !phone && !email)) { empty.push(index); return; }

    const key = phoneKey(phone);
    const nameKey = name.toLowerCase();
    const duplicate = (key.length >= 7 && seenPhones.has(key)) || (email && seenEmails.has(email)) || (!phone && !email && seenNames.has(nameKey));
    if (duplicate) { duplicates.push({ index, name }); return; }
    if (key.length >= 7) seenPhones.add(key);
    if (email) seenEmails.add(email);
    if (!phone && !email) seenNames.add(nameKey);

    const followUpDate = parseDate(get(row, "followUpDate"));
    ready.push({
      businessName: name, contactName: contactName === name ? "" : contactName, phone, email,
      service: get(row, "service"), value: parseAmount(get(row, "value")), ...matchSource(get(row, "source")),
      followUpDate, address: get(row, "address"), industry: get(row, "industry"), notes: get(row, "notes"),
      stage: "New", owner: "You",
    });
  });
  return { ready, duplicates, empty, tooMany: Math.max(0, rows.length - MAX_IMPORT_ROWS) };
}
