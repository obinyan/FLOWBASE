"use client";
import Link from "next/link";

import { useEffect, useState } from "react";
import Icon from "@/components/Icons";
import { formatCurrency, formatCurrencyTotals, useWorkspaceCurrency } from "@/lib/currency";
import { openLeadEditor, LEADS_EVENT, readLeads, kindOf, KIND_LABEL } from "@/lib/leads";
import { ModalPortal } from "@/components/ConfirmDialog";
import { openWhatsApp } from "@/lib/whatsapp";
import { askForEditAccess, useAccess } from "@/components/EditAccess";

const PAYMENT_KEY = "flowbase:payments:v1";
function readPayments() { try { const value = JSON.parse(localStorage.getItem(PAYMENT_KEY) || "[]"); return Array.isArray(value) ? value : []; } catch { return []; } }

export default function LeadDetailsModal({ lead: initialLead, onClose, onHistory }) {
  const workspaceCurrency = useWorkspaceCurrency();
  const { canEdit } = useAccess();
  const [lead, setLead] = useState(initialLead);
  const [payments, setPayments] = useState([]);
  const [notice, setNotice] = useState("");

  useEffect(() => { setLead(initialLead); }, [initialLead]);
  useEffect(() => {
    if (!initialLead) return undefined;
    const sync = () => {
      const fresh = readLeads().find((item) => String(item.id) === String(initialLead.id));
      if (fresh) setLead(fresh);
      setPayments(readPayments().filter((item) => String(item.clientId) === String(initialLead.id)));
    };
    sync();
    const onKey = (event) => event.key === "Escape" && onClose?.();
    window.addEventListener(LEADS_EVENT, sync);
    window.addEventListener("flowbase:lead-edited", sync);
    window.addEventListener("flowbase:payments-updated", sync);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(LEADS_EVENT, sync);
      window.removeEventListener("flowbase:lead-edited", sync);
      window.removeEventListener("flowbase:payments-updated", sync);
      window.removeEventListener("keydown", onKey);
    };
  }, [initialLead, onClose]);

  if (!lead) return null;
  const kind = kindOf(lead);
  const isClient = kind !== "lead";
  const noun = kind;
  const owner = kind === "business" && lead.parentId ? readLeads().find((item) => String(item.id) === String(lead.parentId)) : null;
  const paid = payments.filter((item) => item.status === "Paid");
  const expected = payments.filter((item) => item.status !== "Paid");
  const profileLinks = [
    ["Website", lead.website], ["Instagram", lead.instagram], ["TikTok", lead.tiktok],
    ["LinkedIn", lead.linkedin], ["Facebook", lead.facebook],
  ].filter(([, value]) => value);
  const edit = async () => {
    if (!canEdit) { setNotice(await askForEditAccess(`this ${noun}`)); return; }
    openLeadEditor(lead);
  };

  return <ModalPortal><div className="pipeline-modal-backdrop lead-details-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="pipeline-modal lead-details-modal" role="dialog" aria-modal="true" aria-labelledby="lead-details-title">
      <header><div><h2 id="lead-details-title">{`${KIND_LABEL[kind]} details`}</h2><p>Customer information and current pipeline status.</p></div><button type="button" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button></header>
      <div className="lead-details-body">
        <div className="lead-detail-identity"><span className="pipeline-avatar">{lead.initials || "?"}</span><div><h3>{lead.name}</h3><p>{lead.contact && lead.contact !== "New contact" ? lead.contact : "Contact not provided"}{lead.industry ? ` · ${lead.industry}` : ""}</p></div><span className="lead-detail-stage">{isClient ? KIND_LABEL[kind] : lead.stage || "New"}</span></div>
        <div className="lead-detail-grid">
          <div><small>EMAIL</small><b>{lead.email || "Not provided"}</b></div><div><small>PHONE</small><b>{lead.phone || "Not provided"}</b></div>
          <div><small>ESTIMATED VALUE</small><b>{lead.value ? formatCurrency(lead.value, workspaceCurrency) : "Not set"}</b></div>
          <div><small>PAID SO FAR</small><b>{paid.length ? formatCurrencyTotals(paid, workspaceCurrency) : formatCurrency(0, workspaceCurrency)}</b>{expected.length > 0 && <p className="lead-detail-sub">{formatCurrencyTotals(expected, workspaceCurrency)} still expected</p>}</div>
          {isClient && lead.service && <div><small>SERVICE</small><b>{lead.service}</b></div>}
          {lead.marketingOptOut && <div><small>CAMPAIGNS</small><b>Does not want campaigns</b></div>}
          {kind === "business" && <div><small>OWNED BY</small><b>{owner ? owner.name : "Stands alone"}</b></div>}
          <div><small>SOURCE</small><b>{lead.source || "Other"}{lead.sourceDetail ? ` · ${lead.sourceDetail}` : ""}</b></div>
          <div><small>OWNER</small><b>{lead.owner || "You"}</b></div><div><small>NEXT FOLLOW-UP</small><b>{lead.followUp || "Not scheduled"}</b></div>
          {lead.address && <div className="wide"><small>ADDRESS</small><b>{lead.address}</b></div>}
          {profileLinks.length > 0 && <div className="wide"><small>ONLINE PROFILES</small><div className="lead-detail-links">{profileLinks.map(([label, value]) => <a key={label} href={value.startsWith("http") ? value : `https://${value}`} target="_blank" rel="noreferrer"><Icon name={label === "Instagram" ? "instagram" : label === "LinkedIn" ? "linkedin" : "globeLink"} size={14} />{label}</a>)}</div></div>}
          {lead.about && <div className="wide"><small>ABOUT</small><p>{lead.about}</p></div>}
          {lead.notes && <div className="wide"><small>NOTES</small><p>{lead.notes}</p></div>}
        </div>
        {notice && <p className="lead-detail-notice" role="status">{notice}</p>}
      </div>
      <footer><button type="button" onClick={onClose}>Close</button><button type="button" className="whatsapp-button" onClick={() => openWhatsApp(lead)}><Icon name="chat" size={14} />WhatsApp</button><button type="button" onClick={edit}><Icon name={canEdit ? "pencil" : "lock"} size={14} />{canEdit ? `Edit ${noun}` : "Ask to edit"}</button><button type="button" className="pipeline-add" onClick={() => onHistory?.(lead)}><Icon name="clock" size={14} />View history</button></footer>
      <nav className="lead-work-links" aria-label="Work for this record"><Link href={`/projects?client=${lead.id}`}><Icon name="dashboard" size={13} />Projects</Link><Link href={`/support?client=${lead.id}`}><Icon name="help" size={13} />Support requests</Link><Link href={`/support?client=${lead.id}&new=1`}><Icon name="plus" size={13} />Log a request</Link></nav>
    </section>
  </div></ModalPortal>;
}
