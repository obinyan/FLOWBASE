"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/Icons";
import { ADD_LEAD_EVENT, EDIT_LEAD_EVENT, createLead, readLeads, writeLeads, kindOf, isClientRecord, KIND_LABEL } from "@/lib/leads";
import { confirmAction, ModalPortal } from "@/components/ConfirmDialog";

const BLANK = { businessName: "", contactName: "", email: "", phone: "", website: "", source: "Other", sourceDetail: "", instagram: "", tiktok: "", linkedin: "", facebook: "", address: "", industry: "", value: "", stage: "New", owner: "You", followUpDate: "", about: "", notes: "", service: "", recordType: undefined, parentId: "", marketingOptOut: false };
const SOURCES = ["Website", "Instagram", "TikTok", "LinkedIn", "Facebook", "WhatsApp", "Email", "Phone", "Referral", "Event", "Other"];

function Field({ label, value, onChange, placeholder, type = "text", required = false }) {
  return <label>{label}<input type={type} value={value} onChange={onChange} placeholder={placeholder} required={required} /></label>;
}

export default function AddLeadModal() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(BLANK);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);
  // New leads start with just the basics; the rest opens on request (and always when editing).
  const [more, setMore] = useState(false);

  useEffect(() => {
    const openModal = () => { setEditing(null); setDraft(BLANK); setError(""); setMore(false); setOpen(true); };
    const openEditor = (event) => {
      const lead = event.detail || {};
      setEditing(lead);
      setMore(true);
      setDraft({
        ...BLANK,
        businessName: lead.businessName || lead.name || "",
        contactName: lead.contactName ?? (lead.contact && lead.contact !== "New contact" ? lead.contact : ""),
        email: lead.email || "", phone: lead.phone || "", website: lead.website || "",
        source: lead.source || "Other", sourceDetail: lead.sourceDetail || "",
        instagram: lead.instagram || "", tiktok: lead.tiktok || "", linkedin: lead.linkedin || "", facebook: lead.facebook || "",
        address: lead.address || "", industry: lead.industry || "",
        value: lead.value ? String(lead.value) : "", stage: lead.stage || "New", owner: lead.owner || "You",
        followUpDate: lead.followUpDate || "", about: lead.about || "", notes: lead.notes || "", service: lead.service || "",
        recordType: kindOf(lead) === "lead" ? lead.recordType : kindOf(lead), parentId: lead.parentId || "", marketingOptOut: Boolean(lead.marketingOptOut),
      });
      setError("");
      setOpen(true);
    };
    const closeOnEscape = (event) => event.key === "Escape" && setOpen(false);
    window.addEventListener(ADD_LEAD_EVENT, openModal);
    window.addEventListener(EDIT_LEAD_EVENT, openEditor);
    window.addEventListener("keydown", closeOnEscape);
    return () => { window.removeEventListener(ADD_LEAD_EVENT, openModal); window.removeEventListener(EDIT_LEAD_EVENT, openEditor); window.removeEventListener("keydown", closeOnEscape); };
  }, []);

  const change = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const submit = (event) => {
    event.preventDefault();
    if (!draft.businessName.trim()) { setError("Enter a business or customer name."); return; }
    if (editing) { void saveEdit(); return; }
    const lead = createLead(draft);
    writeLeads([lead, ...readLeads()]);
    setOpen(false);
  };
  const saveEdit = async () => {
    const name = draft.businessName.trim();
    const ok = await confirmAction({ title: "Save these changes?", message: `The details for ${name} will be updated for everyone in this workspace.`, confirmLabel: "Save changes", tone: "neutral" });
    if (!ok) return;
    const updated = {
      ...editing,
      ...draft,
      name, businessName: name,
      contactName: draft.contactName.trim(), contact: draft.contactName.trim() || "New contact",
      initials: name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase(),
      value: Number(draft.value) || 0,
      parentId: draft.recordType === "business" ? draft.parentId : "",
      followUp: draft.followUpDate ? new Date(`${draft.followUpDate}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "Not scheduled",
      updatedAt: new Date().toISOString(),
    };
    // A client that is no longer a client stops owning businesses.
    const releases = kindOf(editing) === "client" && kindOf(updated) !== "client";
    writeLeads(readLeads().map((lead) => String(lead.id) === String(editing.id) ? updated : releases && String(lead.parentId) === String(editing.id) ? { ...lead, parentId: "" } : lead));
    window.dispatchEvent(new CustomEvent("flowbase:lead-edited", { detail: updated }));
    setOpen(false);
  };
  const kind = editing ? (kindOf({ ...editing, recordType: draft.recordType }) ) : "lead";
  const isClient = kind !== "lead";
  const noun = kind;
  const ownerChoices = kind === "business" ? readLeads().filter((item) => !item.archived && isClientRecord(item) && String(item.id) !== String(editing?.id)) : [];

  const quick = !editing && !more;
  if (!open) return null;
  return <ModalPortal><div className="pipeline-modal-backdrop add-lead-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setOpen(false)}>
    <section className="pipeline-modal add-lead-modal" role="dialog" aria-modal="true" aria-labelledby="add-lead-title">
      <header><div><h2 id="add-lead-title">{editing ? `Edit ${noun}` : "Add a lead"}</h2><p>{editing ? `Update the details saved for this ${noun}.` : quick ? "Just the basics for now. Add the rest any time from the lead's page." : "Add contact details and keep the information you have in one place."}</p></div><button type="button" aria-label="Close" onClick={() => setOpen(false)}><Icon name="close" size={18} /></button></header>
      <form onSubmit={submit}>
        {quick ? <div className="add-lead-form-grid add-lead-quick">
          <div className="add-lead-group"><div className="add-lead-fields two">
            <label>Name<input value={draft.businessName} onChange={(e) => change("businessName", e.target.value)} placeholder="Person or business, e.g. Ada's Boutique" required autoFocus /></label>
            <Field label="Phone / WhatsApp" value={draft.phone} onChange={(e) => change("phone", e.target.value)} placeholder="+234 800 000 0000" type="tel" />
            <Field label="What they want" value={draft.service} onChange={(e) => change("service", e.target.value)} placeholder="e.g. Shopify store, website redesign" />
            <label>Estimated value<input type="number" min="0" inputMode="numeric" value={draft.value} onChange={(e) => change("value", e.target.value)} placeholder="0" /></label>
          </div></div>
          <button type="button" className="add-lead-more" onClick={() => setMore(true)}><Icon name="plus" size={14} />Add more details <small>Email, social pages, source, follow-up date, notes</small></button>
        </div> : <div className="add-lead-form-grid">
          <div className="add-lead-group"><div className="add-lead-fields two"><Field label="Business / customer name" value={draft.businessName} onChange={(e) => change("businessName", e.target.value)} placeholder="e.g. The Good Store" required /><Field label="Website address" value={draft.website} onChange={(e) => change("website", e.target.value)} placeholder="https://example.com" type="url" /><label>Industry<input value={draft.industry} onChange={(e) => change("industry", e.target.value)} placeholder="e.g. Retail, Technology" /></label><label>Estimated value<input type="number" min="0" value={draft.value} onChange={(e) => change("value", e.target.value)} placeholder="0" /></label><label className="wide">About the customer<textarea value={draft.about} onChange={(e) => change("about", e.target.value)} placeholder="What should your team know about this customer?" rows="3" /></label></div></div>
          <div className="add-lead-group"><div className="add-lead-fields two"><Field label="Contact name" value={draft.contactName} onChange={(e) => change("contactName", e.target.value)} placeholder="Full name" /><Field label="Email address" value={draft.email} onChange={(e) => change("email", e.target.value)} placeholder="name@company.com" type="email" /><Field label="Phone number" value={draft.phone} onChange={(e) => change("phone", e.target.value)} placeholder="+234 800 000 0000" type="tel" /><label className="wide">Business address<input value={draft.address} onChange={(e) => change("address", e.target.value)} placeholder="Street, city, country" /></label></div></div>
          <div className="add-lead-group"><div className="add-lead-fields two"><Field label="Instagram" value={draft.instagram} onChange={(e) => change("instagram", e.target.value)} placeholder="@username or profile URL" /><Field label="TikTok" value={draft.tiktok} onChange={(e) => change("tiktok", e.target.value)} placeholder="@username or profile URL" /><Field label="LinkedIn" value={draft.linkedin} onChange={(e) => change("linkedin", e.target.value)} placeholder="Profile or company URL" /><Field label="Facebook" value={draft.facebook} onChange={(e) => change("facebook", e.target.value)} placeholder="Profile or page URL" /></div></div>
          <div className="add-lead-group"><h3>{`${KIND_LABEL[kind]} setup`}</h3><div className="add-lead-fields two"><label>Source<select value={draft.source} onChange={(e) => change("source", e.target.value)}>{SOURCES.map((source) => <option key={source}>{source}</option>)}</select></label><Field label="Source details" value={draft.sourceDetail} onChange={(e) => change("sourceDetail", e.target.value)} placeholder="Campaign, referral name, etc." /><Field label={isClient ? "Service" : "What they want"} value={draft.service} onChange={(e) => change("service", e.target.value)} placeholder="e.g. Website redesign" />{isClient && <label>Record type<select value={draft.recordType} onChange={(e) => change("recordType", e.target.value)}><option value="client">Client (a person you work for)</option><option value="business">Business (a company you work for)</option></select></label>}{kind === "business" && <label>Owned by<select value={draft.parentId} onChange={(e) => change("parentId", e.target.value)}><option value="">Stands alone</option>{ownerChoices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}<label>Pipeline stage<select value={draft.stage} onChange={(e) => change("stage", e.target.value)}><option>New</option><option>Contacted</option><option>Qualified</option><option>Proposal</option><option>Won</option></select></label><Field label="Follow-up date" value={draft.followUpDate} onChange={(e) => change("followUpDate", e.target.value)} type="date" /><label className="wide">Notes<textarea value={draft.notes} onChange={(e) => change("notes", e.target.value)} placeholder="Add any other useful details" rows="2" /></label></div></div>
          <label className="add-lead-optout"><input type="checkbox" checked={Boolean(draft.marketingOptOut)} onChange={(e) => change("marketingOptOut", e.target.checked)} /><span><b>Do not send campaigns</b><small>Leave this person out of email, SMS and WhatsApp campaigns. Set automatically when they unsubscribe.</small></span></label>
        </div>}
        {error && <p className="add-lead-error" role="alert">{error}</p>}
        <footer><button type="button" onClick={() => setOpen(false)}>Cancel</button><button className="pipeline-add" type="submit"><Icon name={editing ? "check" : "plus"} size={15} />{editing ? "Save changes" : "Add lead"}</button></footer>
      </form>
    </section>
  </div></ModalPortal>;
}
