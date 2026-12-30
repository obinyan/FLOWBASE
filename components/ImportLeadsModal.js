"use client";

import { useMemo, useRef, useState } from "react";
import Icon from "@/components/Icons";
import { ModalPortal } from "@/components/ConfirmDialog";
import { createLead, importLeads, readLeads } from "@/lib/leads";
import { IMPORT_FIELDS, MAX_IMPORT_ROWS, buildImport, guessMapping, looksLikeHeaders, readImportFile } from "@/lib/leadImport";

// Leads → Import: bring in contacts from Excel, Google Sheets, Google Contacts or a phone's contacts file.
export default function ImportLeadsModal({ open, onClose }) {
  const [step, setStep] = useState("choose"); // choose → match → done
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState([]);
  const [hasHeaders, setHasHeaders] = useState(true);
  const [mapping, setMapping] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef(null);

  const headers = hasHeaders ? rows[0] || [] : (rows[0] || []).map((_, index) => `Column ${index + 1}`);
  const dataRows = hasHeaders ? rows.slice(1) : rows;
  const plan = useMemo(() => (step === "match" ? buildImport(dataRows, mapping, readLeads()) : null), [step, rows, hasHeaders, mapping]); // eslint-disable-line react-hooks/exhaustive-deps
  const named = mapping.name !== undefined || mapping.firstName !== undefined || mapping.contactName !== undefined || mapping.phone !== undefined;

  const reset = () => { setStep("choose"); setFileName(""); setRows([]); setMapping({}); setError(""); setBusy(false); setProgress(0); setResult(null); };
  const close = () => { if (busy) return; reset(); onClose(); };

  const takeFile = async (file) => {
    if (!file) return;
    setError(""); setBusy(true);
    try {
      const read = await readImportFile(file);
      if (!read.length) throw new Error("That file has no rows to import.");
      const headerRow = looksLikeHeaders(read[0]);
      setRows(read);
      setHasHeaders(headerRow);
      setMapping(headerRow ? guessMapping(read[0]) : {});
      setFileName(file.name);
      setStep("match");
    } catch (problem) {
      setError(problem.message || "That file couldn't be read.");
    } finally { setBusy(false); if (inputRef.current) inputRef.current.value = ""; }
  };

  const setField = (field, column) => setMapping((current) => {
    const next = { ...current };
    Object.keys(next).forEach((key) => { if (next[key] === column && key !== field) delete next[key]; });
    if (column === "") delete next[field]; else next[field] = column;
    return next;
  });

  const runImport = async () => {
    if (!plan?.ready.length) return;
    setBusy(true); setError(""); setProgress(0);
    const leads = plan.ready.map((details) => createLead(details));
    try {
      const saved = await importLeads(leads, setProgress);
      setResult({ saved, duplicates: plan.duplicates.length, empty: plan.empty.length });
      setStep("done");
    } catch (problem) {
      setError(`${problem.saved ? `${problem.saved} leads were saved, then the import stopped: ` : "The import didn't finish: "}${problem.message}`);
    } finally { setBusy(false); }
  };

  if (!open) return null;
  const columnOptions = headers.map((header, index) => ({ value: index, label: String(header || `Column ${index + 1}`) }));
  const preview = plan?.ready.slice(0, 5) || [];

  return <ModalPortal><div className="pipeline-modal-backdrop add-lead-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && close()}>
    <section className="pipeline-modal add-lead-modal import-modal" role="dialog" aria-modal="true" aria-labelledby="import-title">
      <header><div><h2 id="import-title">Import leads</h2><p>{step === "match" ? `From ${fileName}. Check that the columns line up, then import.` : step === "done" ? "Your leads are in." : "Bring in contacts you already have, from Excel, Google Sheets or your phone."}</p></div><button type="button" aria-label="Close" onClick={close}><Icon name="close" size={18} /></button></header>

      {step === "choose" && <div className="import-body">
        <label className={`import-drop${dragging ? " is-dragging" : ""}`}
          onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); setDragging(false); takeFile(event.dataTransfer.files?.[0]); }}>
          <input ref={inputRef} type="file" accept=".csv,.xlsx,.xls,.vcf,.txt,text/csv,text/vcard,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => takeFile(event.target.files?.[0])} />
          <Icon name="download" size={26} />
          <b>{busy ? "Reading the file…" : "Choose a file or drop it here"}</b>
          <small>Excel (.xlsx), CSV, or phone contacts (.vcf) · up to {MAX_IMPORT_ROWS.toLocaleString()} rows</small>
        </label>
        <div className="import-tips">
          <p><b>From Excel or Google Sheets:</b> upload the file as it is, or download it as CSV first. One person or business per row works best, with column names in the first row.</p>
          <p><b>From your phone:</b> export your contacts as a .vcf file. On Android, open the Contacts app and look for Export (often under Fix & manage → Export to file). On iPhone, go to iCloud.com → Contacts, select the contacts and choose Export vCard. Then upload the file here.</p>
          <p>Anyone already in Flowbase with the same phone number or email is skipped, so importing the same file twice won't make copies.</p>
        </div>
        {error && <p className="import-error" role="alert">{error}</p>}
      </div>}

      {step === "match" && plan && <div className="import-body">
        <label className="import-header-toggle"><input type="checkbox" checked={hasHeaders} onChange={(event) => { const on = event.target.checked; setHasHeaders(on); setMapping(on ? guessMapping(rows[0]) : {}); }} /> The first row has column names</label>
        <div className="import-map">
          {IMPORT_FIELDS.map((field) => <label key={field.key}><span>{field.label}</span>
            <select value={mapping[field.key] ?? ""} onChange={(event) => setField(field.key, event.target.value === "" ? "" : Number(event.target.value))}>
              <option value="">Don't import</option>
              {columnOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select></label>)}
        </div>
        {!named && <p className="import-error">Choose which column has the name or phone number.</p>}
        <div className="import-summary">
          <span><b>{plan.ready.length.toLocaleString()}</b> new {plan.ready.length === 1 ? "lead" : "leads"} to add</span>
          {plan.duplicates.length > 0 && <span><b>{plan.duplicates.length}</b> already in Flowbase or repeated, skipped</span>}
          {plan.empty.length > 0 && <span><b>{plan.empty.length}</b> {plan.empty.length === 1 ? "row has" : "rows have"} no name, phone or email, skipped</span>}
          {plan.tooMany > 0 && <span><b>{plan.tooMany.toLocaleString()}</b> rows over the {MAX_IMPORT_ROWS.toLocaleString()} limit; import them in a second file</span>}
        </div>
        {preview.length > 0 && <div className="import-preview" role="region" aria-label="First rows to import"><table><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>What they want</th><th>Value</th></tr></thead><tbody>
          {preview.map((lead, index) => <tr key={index}><td>{lead.businessName}{lead.contactName ? <small>{lead.contactName}</small> : null}</td><td>{lead.phone}</td><td>{lead.email}</td><td>{lead.service}</td><td>{lead.value ? lead.value.toLocaleString() : ""}</td></tr>)}
        </tbody></table>{plan.ready.length > preview.length && <small>…and {(plan.ready.length - preview.length).toLocaleString()} more</small>}</div>}
        <p className="import-note">They're added as new leads owned by you, in the first pipeline stage. Clients can be moved across from each lead's page.</p>
        {error && <p className="import-error" role="alert">{error}</p>}
      </div>}

      {step === "done" && result && <div className="import-body import-done">
        <Icon name="checkCircle" size={30} />
        <b>{result.saved.toLocaleString()} {result.saved === 1 ? "lead" : "leads"} imported</b>
        <small>{[result.duplicates && `${result.duplicates} skipped as already in Flowbase`, result.empty && `${result.empty} empty rows skipped`].filter(Boolean).join(" · ") || "Nothing was skipped."}</small>
      </div>}

      <footer>
        {step === "match" && <button type="button" onClick={reset} disabled={busy}>Choose another file</button>}
        {step !== "match" && <button type="button" onClick={close} disabled={busy}>{step === "done" ? "Close" : "Cancel"}</button>}
        {step === "match" && <button className="pipeline-add" type="button" onClick={runImport} disabled={busy || !named || !plan?.ready.length}>
          <Icon name="plus" size={15} />{busy ? `Importing… ${progress ? `${progress} saved` : ""}` : `Import ${plan?.ready.length.toLocaleString() || 0} ${plan?.ready.length === 1 ? "lead" : "leads"}`}
        </button>}
        {step === "done" && <button className="pipeline-add" type="button" onClick={reset}><Icon name="plus" size={15} />Import another file</button>}
      </footer>
    </section>
  </div></ModalPortal>;
}
