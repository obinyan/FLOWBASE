"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Icon from "@/components/Icons";
import PipelineBoard from "@/components/PipelineBoard";
import LeadsTable from "@/components/LeadsTable";
import { createLead, LEADS_EVENT, openLeadEditor, readLeads, writeLeads, isClientRecord, isBusinessRecord, isLeadRecord, kindOf, KIND_LABEL } from "@/lib/leads";
import { openWhatsApp } from "@/lib/whatsapp";
import { downloadPdf, pdfDate, pdfFileName } from "@/lib/pdf";
import { confirmAction } from "@/components/ConfirmDialog";
import { askForEditAccess, useAccess } from "@/components/EditAccess";
import { readTasks, TASKS_EVENT } from "@/lib/tasks";
import { CURRENCIES, formatCurrency, formatCurrencyTotals, readWorkspaceCurrency } from "@/lib/currency";
import { clearWorkspacePayments, deleteWorkspaceRecord } from "@/lib/backendSync";

const PAYMENT_KEY = "flowbase:payments:v1";
const ACTIVITY_KEY = "flowbase:client-activity:v1";
const tabs = ["Overview", "Pipeline", "Leads", "Clients", "Businesses", "Payments"];
// Clients and businesses are both accounts you work for.
const isClient = (item) => !isLeadRecord(item);
const BLANK_ACCOUNT = { name: "", contact: "", email: "", phone: "", value: "", service: "", notes: "", parentId: "" };
const money = (value, currency = readWorkspaceCurrency()) => formatCurrency(value, currency, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function readStored(key) { try { const value = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(value) ? value : []; } catch { return []; } }

export default function WorkspaceBoard() {
  const [tab, setTab] = useState("Overview");
  const [leads, setLeads] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [payments, setPayments] = useState([]);
  const [activity, setActivity] = useState([]);
  const [showClientForm, setShowClientForm] = useState(false);
  const [draft, setDraft] = useState(BLANK_ACCOUNT);
  const [editingActivity, setEditingActivity] = useState(null);
  const [editingPayment, setEditingPayment] = useState(null);
  const { canEdit } = useAccess();
  const [selectedClient, setSelectedClient] = useState(null);
  const [workNote, setWorkNote] = useState("");
  const [paymentDraft, setPaymentDraft] = useState({ clientId: "", service: "", amount: "", currency: "USD", status: "Paid", date: new Date().toISOString().slice(0, 10), source: "Manual" });
  const [notice, setNotice] = useState("");
  const [workspaceCurrency, setWorkspaceCurrency] = useState("USD");

  const refresh = () => {
    setLeads(readLeads());
    setTasks(readTasks());
    setPayments(readStored(PAYMENT_KEY));
    setActivity(readStored(ACTIVITY_KEY));
    setSelectedClient((current) => current ? (readLeads().find((item) => String(item.id) === String(current.id)) || current) : current);
  };
  const flash = (message) => { setNotice(message); if (message) window.setTimeout(() => setNotice((current) => current === message ? "" : current), 5000); };
  // Owners/admins (and members an admin allowed) may change or delete. Others are asked to request access.
  const allowed = async (what) => {
    if (canEdit) return true;
    const message = await askForEditAccess(what);
    if (message) flash(message);
    return false;
  };
  useEffect(() => {
    const currentCurrency = readWorkspaceCurrency();
    setWorkspaceCurrency(currentCurrency);
    setPaymentDraft((current) => ({ ...current, currency: currentCurrency }));
    const currencyChanged = () => {
      const nextCurrency = readWorkspaceCurrency();
      setWorkspaceCurrency(nextCurrency);
      setPaymentDraft((current) => ({ ...current, currency: nextCurrency }));
    };
    const applySection = (section) => {
      const selected = tabs.find((item) => item.toLowerCase() === section);
      setTab(selected || "Overview");
      if (!selected || selected === "Overview") setSelectedClient(null);
    };
    const syncSectionFromUrl = () => applySection(new URLSearchParams(window.location.search).get("tab") || "");
    const onWorkspaceSectionChange = (event) => {
      const section = event.detail || "";
      applySection(section);
      if (!section) refresh();
    };
    syncSectionFromUrl();
    refresh();
    // /workspace?tab=clients&open=<id> (from search and notifications) opens that client or business.
    const openFromUrl = () => {
      const openId = new URLSearchParams(window.location.search).get("open");
      if (!openId) return false;
      const record = readLeads().find((item) => String(item.id) === String(openId));
      if (record) setSelectedClient(record);
      return Boolean(record);
    };
    if (!openFromUrl()) window.addEventListener("flowbase:records-ready", openFromUrl, { once: true });
    window.addEventListener("popstate", syncSectionFromUrl);
    window.addEventListener("flowbase:workspace-section-changed", onWorkspaceSectionChange);
    window.addEventListener(LEADS_EVENT, refresh);
    window.addEventListener(TASKS_EVENT, refresh);
    window.addEventListener("flowbase:payments-updated", refresh);
    window.addEventListener("flowbase:client-activity-updated", refresh);
    window.addEventListener("storage", refresh);
    window.addEventListener("flowbase:currency-updated", currencyChanged);
    window.addEventListener("flowbase:records-ready", currencyChanged);
    return () => {
      window.removeEventListener("popstate", syncSectionFromUrl);
      window.removeEventListener("flowbase:workspace-section-changed", onWorkspaceSectionChange);
      window.removeEventListener(LEADS_EVENT, refresh);
      window.removeEventListener(TASKS_EVENT, refresh);
      window.removeEventListener("flowbase:payments-updated", refresh);
      window.removeEventListener("flowbase:client-activity-updated", refresh);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("flowbase:currency-updated", currencyChanged);
      window.removeEventListener("flowbase:records-ready", currencyChanged);
    };
  }, []);

  const accounts = useMemo(() => leads.filter((item) => !item.archived && isClient(item)), [leads]);
  const clients = useMemo(() => accounts.filter(isClientRecord), [accounts]);
  const businesses = useMemo(() => accounts.filter(isBusinessRecord), [accounts]);
  const accountKind = tab === "Businesses" ? "business" : "client";
  const accountList = accountKind === "business" ? businesses : clients;
  const nameOf = (id) => leads.find((item) => String(item.id) === String(id))?.name || "";
  const prospects = useMemo(() => leads.filter((item) => !item.archived && !isClient(item)), [leads]);
  const setView = (value) => {
    setTab(value);
    const query = value === "Overview" ? "" : `?tab=${value.toLowerCase()}`;
    window.history.replaceState({}, "", `/workspace${query}`);
    window.dispatchEvent(new CustomEvent("flowbase:workspace-section-changed", { detail: value === "Overview" ? "" : value.toLowerCase() }));
    setSelectedClient(null);
  };
  const addClient = (event) => {
    event.preventDefault();
    if (!draft.name.trim()) return;
    const kind = accountKind;
    const record = createLead({ businessName: draft.name, contactName: draft.contact || (kind === "client" ? draft.name : ""), email: draft.email, phone: draft.phone, value: draft.value, source: kind === "business" ? "Existing business" : "Existing client", stage: "Won", owner: "You", about: draft.notes, service: draft.service, recordType: kind, parentId: kind === "business" ? draft.parentId : "" });
    const next = [record, ...readLeads()];
    writeLeads(next);
    const owner = kind === "business" && draft.parentId ? nameOf(draft.parentId) : "";
    const entry = { id: crypto.randomUUID(), clientId: record.id, type: "system", title: `${KIND_LABEL[kind]} added`, note: `${record.name} was added as ${kind === "business" ? "a business" : "an existing client"}${owner ? `, owned by ${owner}` : ""}.`, createdAt: new Date().toISOString() };
    const nextActivity = [entry, ...readStored(ACTIVITY_KEY)];
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify(nextActivity));
    setDraft(BLANK_ACCOUNT);
    setShowClientForm(false);
    setSelectedClient(record);
    refresh();
  };
  const addWorkNote = (event) => {
    event.preventDefault();
    if (!selectedClient || !workNote.trim()) return;
    const entry = { id: crypto.randomUUID(), clientId: selectedClient.id, type: "work", title: "Work update", note: workNote.trim(), createdAt: new Date().toISOString() };
    const next = [entry, ...readStored(ACTIVITY_KEY)];
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event("flowbase:client-activity-updated"));
    setWorkNote("");
  };
  const addPayment = (event) => {
    event.preventDefault();
    if (!paymentDraft.clientId || !Number(paymentDraft.amount)) return;
    const record = { ...paymentDraft, currency: paymentDraft.currency || workspaceCurrency, id: crypto.randomUUID(), amount: Number(paymentDraft.amount), clientId: String(paymentDraft.clientId), createdAt: new Date().toISOString() };
    const next = [record, ...readStored(PAYMENT_KEY)];
    localStorage.setItem(PAYMENT_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event("flowbase:payments-updated"));
    const account = leads.find((item) => String(item.id) === record.clientId);
    if (account && isClient(account)) {
      const activityEntry = { id: crypto.randomUUID(), clientId: record.clientId, paymentId: record.id, type: "payment", title: `${record.status} payment recorded`, note: `${record.service || "Payment"} · ${money(record.amount, record.currency)}`, createdAt: new Date().toISOString() };
      localStorage.setItem(ACTIVITY_KEY, JSON.stringify([activityEntry, ...readStored(ACTIVITY_KEY)]));
      window.dispatchEvent(new Event("flowbase:client-activity-updated"));
    }
    setPaymentDraft((current) => ({ ...current, service: "", amount: "", currency: workspaceCurrency }));
    setNotice("Payment record saved.");
    window.setTimeout(() => setNotice(""), 3000);
  };
  const savePayment = async (event) => {
    event.preventDefault();
    if (!editingPayment || !(Number(editingPayment.amount) > 0)) return;
    if (!(await allowed("payment records"))) return;
    const ok = await confirmAction({ title: "Save payment changes?", message: `This payment will be updated to ${money(Number(editingPayment.amount), editingPayment.currency || workspaceCurrency)} (${editingPayment.status}).`, confirmLabel: "Save changes", tone: "neutral" });
    if (!ok) return;
    const updated = { ...editingPayment, amount: Number(editingPayment.amount), clientId: String(editingPayment.clientId) };
    localStorage.setItem(PAYMENT_KEY, JSON.stringify(readStored(PAYMENT_KEY).map((item) => item.id === updated.id ? updated : item)));
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify(readStored(ACTIVITY_KEY).map((item) => item.paymentId === updated.id ? { ...item, title: `${updated.status} payment recorded`, note: `${updated.service || "Payment"} · ${money(updated.amount, updated.currency)}` } : item)));
    window.dispatchEvent(new Event("flowbase:payments-updated"));
    window.dispatchEvent(new Event("flowbase:client-activity-updated"));
    setEditingPayment(null);
    refresh();
    flash("Payment record updated.");
  };
  const startPaymentEdit = async (payment) => {
    if (!(await allowed("payment records"))) return;
    setEditingPayment({ ...payment, amount: String(payment.amount ?? ""), currency: payment.currency || workspaceCurrency });
  };
  const saveActivity = async (event) => {
    event.preventDefault();
    if (!editingActivity || !editingActivity.note.trim()) return;
    const ok = await confirmAction({ title: "Save activity changes?", message: "The activity entry will be updated in this client's history.", confirmLabel: "Save changes", tone: "neutral" });
    if (!ok) return;
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify(readStored(ACTIVITY_KEY).map((item) => item.id === editingActivity.id ? { ...item, title: editingActivity.title.trim() || item.title, note: editingActivity.note.trim() } : item)));
    window.dispatchEvent(new Event("flowbase:client-activity-updated"));
    setEditingActivity(null);
    refresh();
    flash("Activity entry updated.");
  };
  const startActivityEdit = async (item) => {
    if (!(await allowed("activity entries"))) return;
    setEditingActivity({ id: item.id, title: item.title || "", note: item.note || "" });
  };
  const editClient = async (client) => {
    if (!(await allowed(`this ${kindOf(client)}`))) return;
    openLeadEditor(client);
  };
  const archiveClient = async (client) => {
    const noun = kindOf(client);
    if (!(await allowed(`this ${noun}`))) return;
    const ok = await confirmAction({ title: `Archive ${client.name}?`, message: `The ${noun} will be hidden from your ${noun === "business" ? "businesses" : "client"} list. You can restore it later from Leads → Archived.`, confirmLabel: "Archive", tone: "neutral" });
    if (!ok) return;
    writeLeads(readLeads().map((item) => item.id === client.id ? { ...item, archived: true } : item));
    if (selectedClient?.id === client.id) setSelectedClient(null);
    refresh();
  };
  const deleteClient = async (client) => {
    const noun = kindOf(client);
    if (!(await allowed(`this ${noun}`))) return;
    const owned = noun === "client" ? businesses.filter((item) => String(item.parentId) === String(client.id)).length : 0;
    const ok = await confirmAction({ title: `Delete ${client.name}?`, message: `This removes the ${noun} and its activity history for everyone in this workspace.${owned ? ` Its ${owned === 1 ? "business" : `${owned} businesses`} will stay, standing alone.` : ""} This cannot be undone.`, confirmLabel: `Delete ${noun}` });
    if (!ok) return;
    writeLeads(readLeads().filter((item) => item.id !== client.id).map((item) => String(item.parentId) === String(client.id) ? { ...item, parentId: "" } : item));
    const rest = readStored(ACTIVITY_KEY).filter((item) => String(item.clientId) !== String(client.id));
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify(rest));
    if (selectedClient?.id === client.id) setSelectedClient(null);
    refresh();
  };
  const clearClientActivity = async () => {
    if (!(await allowed("activity entries"))) return;
    const ok = await confirmAction({ title: "Clear all activity?", message: `Every activity entry for ${selectedClient.name} will be deleted. This cannot be undone.`, confirmLabel: "Clear activity" });
    if (!ok) return;
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify(readStored(ACTIVITY_KEY).filter((item) => String(item.clientId) !== String(selectedClient.id))));
    window.dispatchEvent(new Event("flowbase:client-activity-updated"));
    refresh();
  };
  const paymentRow = (payment, showAccount = true) => {
    const account = leads.find((record) => String(record.id) === String(payment.clientId));
    if (editingPayment?.id === payment.id) return <form className="payments-row inline-edit-form" key={payment.id} onSubmit={savePayment}>
      <div className="inline-edit-grid">
        <label>Lead or client<select value={editingPayment.clientId} onChange={(event) => setEditingPayment({ ...editingPayment, clientId: event.target.value })}>{leads.map((record) => <option key={record.id} value={record.id}>{record.name}</option>)}</select></label>
        <label>Service<input value={editingPayment.service || ""} onChange={(event) => setEditingPayment({ ...editingPayment, service: event.target.value })} placeholder="Service or reason"/></label>
        <label>Amount<input type="number" min="0.01" step="0.01" required value={editingPayment.amount} onChange={(event) => setEditingPayment({ ...editingPayment, amount: event.target.value })}/></label>
        <label>Currency<select value={editingPayment.currency} onChange={(event) => setEditingPayment({ ...editingPayment, currency: event.target.value })}>{CURRENCIES.map((currency) => <option key={currency.code} value={currency.code}>{currency.code}</option>)}</select></label>
        <label>Status<select value={editingPayment.status} onChange={(event) => setEditingPayment({ ...editingPayment, status: event.target.value })}><option>Paid</option><option>Expected</option><option>Overdue</option></select></label>
        <label>Date<input type="date" value={editingPayment.date || ""} onChange={(event) => setEditingPayment({ ...editingPayment, date: event.target.value })}/></label>
      </div>
      <div className="inline-edit-buttons"><button type="button" onClick={() => setEditingPayment(null)}>Cancel</button><button type="submit">Save payment</button></div>
    </form>;
    return <article className="payments-row" key={payment.id}>{showAccount ? <b>{account?.name || "Removed account"}</b> : <b>{payment.service || "Payment"}</b>}<span>{showAccount ? payment.service || "—" : payment.source || "Manual"}</span><span>{payment.date}</span><strong>{money(payment.amount, payment.currency || workspaceCurrency)}</strong><span><i className={`payment-status ${String(payment.status || "").toLowerCase()}`}>{payment.status}</i><small>{payment.source || "Manual"}</small><span className="row-edit-actions"><button type="button" onClick={() => startPaymentEdit(payment)} aria-label={`Edit payment for ${account?.name || "account"}`}>Edit</button><button type="button" className="danger" onClick={() => deletePayment(payment)} aria-label={`Delete payment for ${account?.name || "account"}`}>Delete</button></span></span></article>;
  };
  const deletePayment = async (payment) => {
    if (!(await allowed("payment records"))) return;
    if (!(await confirmAction({ title: "Delete this payment?", message: `${money(payment.amount, payment.currency || workspaceCurrency)} · ${payment.service || "Payment"} will be removed. This cannot be undone.`, confirmLabel: "Delete payment" }))) return;
    try {
      await deleteWorkspaceRecord("payments", payment.id);
      refresh();
      setNotice("Payment record deleted.");
    } catch (error) {
      setNotice(error.message || "Payment record could not be deleted.");
    }
  };
  const deleteActivity = async (item) => {
    if (!(await allowed("activity entries"))) return;
    if (!(await confirmAction({ title: "Delete this activity entry?", message: `“${item.note || item.title}” will be removed from the history. This cannot be undone.`, confirmLabel: "Delete entry" }))) return;
    try {
      await deleteWorkspaceRecord("lead_activities", item.id);
      refresh();
      setNotice("Activity entry deleted.");
    } catch (error) {
      setNotice(error.message || "Activity entry could not be deleted. Run the latest Supabase migration if needed.");
    }
  };
  const clearPayments = async () => {
    if (!payments.length || !(await allowed("payment records"))) return;
    if (!(await confirmAction({ title: `Delete all ${payments.length} payments?`, message: "Every payment record in this workspace will be removed. This cannot be undone.", confirmLabel: "Delete all" }))) return;
    try {
      await clearWorkspacePayments();
      refresh();
      setNotice("Payment records cleared.");
    } catch (error) {
      setNotice(error.message || "Payment records could not be cleared.");
    }
  };
  const selectedKind = selectedClient ? kindOf(selectedClient) : "client";
  const selectedOwner = selectedKind === "business" && selectedClient?.parentId ? clients.find((item) => String(item.id) === String(selectedClient.parentId)) || null : null;
  const ownedBusinesses = selectedKind === "client" && selectedClient ? businesses.filter((item) => String(item.parentId) === String(selectedClient.id)) : [];
  const selectedActivity = selectedClient ? activity.filter((item) => String(item.clientId) === String(selectedClient.id)) : [];
  const selectedPayments = selectedClient ? payments.filter((item) => String(item.clientId) === String(selectedClient.id)) : [];
  const received = formatCurrencyTotals(payments.filter((item) => item.status === "Paid"), workspaceCurrency);
  const selectedReceived = selectedPayments.filter((item) => item.status === "Paid");
  const [pdfBusy, setPdfBusy] = useState("");
  const runPdf = async (which, build) => {
    if (pdfBusy) return;
    setPdfBusy(which);
    try { await downloadPdf(build()); } catch { setNotice("The PDF could not be made. Check your connection and try again."); }
    finally { setPdfBusy(""); }
  };
  const paidFor = (record) => formatCurrencyTotals(payments.filter((item) => String(item.clientId) === String(record.id) && item.status === "Paid"), workspaceCurrency);
  const exportAccountsPdf = () => runPdf("accounts", () => {
    const isBiz = accountKind === "business";
    return {
      title: isBiz ? "Businesses" : "Clients",
      subtitle: isBiz ? "Companies you work for, on their own or owned by one of your clients." : "People you work for, with their businesses and payments.",
      summary: [{ label: isBiz ? "Businesses" : "Clients", value: accountList.length }, { label: "Payments received", value: formatCurrencyTotals(payments.filter((item) => item.status === "Paid" && accountList.some((a) => String(a.id) === String(item.clientId))), workspaceCurrency) }],
      sections: [{ title: isBiz ? "Businesses" : "Clients", columns: ["Name", "Contact", "Email", "Phone", "Service", isBiz ? "Owned by" : "Businesses", "Paid"],
        rows: accountList.map((a) => [a.name, a.contact && a.contact !== "New contact" ? a.contact : "", a.email || "", a.phone || "", a.service || "",
          isBiz ? (a.parentId && nameOf(a.parentId) ? nameOf(a.parentId) : "Stands alone") : businesses.filter((b) => String(b.parentId) === String(a.id)).map((b) => b.name).join(", "), paidFor(a)]) }],
      landscape: true, fileName: pdfFileName(isBiz ? "flowbase-businesses" : "flowbase-clients"),
    };
  });
  const exportPaymentsPdf = () => runPdf("payments", () => {
    const byStatus = (status) => payments.filter((item) => item.status === status);
    const sorted = [...payments].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    return {
      title: "Payments", subtitle: "Payment records kept in Flowbase. Flowbase records payments; it does not move money.",
      summary: [{ label: "Received", value: formatCurrencyTotals(byStatus("Paid"), workspaceCurrency) }, { label: "Expected", value: formatCurrencyTotals(byStatus("Expected"), workspaceCurrency) }, { label: "Overdue", value: formatCurrencyTotals(byStatus("Overdue"), workspaceCurrency) }, { label: "Records", value: payments.length }],
      sections: [{ title: "Payment records", columns: ["Date", "Record", "Type", "Service or reason", "Amount", "Status", "Source"],
        rows: sorted.map((item) => { const account = leads.find((r) => String(r.id) === String(item.clientId)); return [pdfDate(item.date), account?.name || "Removed record", account ? KIND_LABEL[kindOf(account)] : "", item.service || "", money(item.amount, item.currency || workspaceCurrency), item.status || "", item.source || "Manual"]; }),
        columnStyles: { 0: { cellWidth: 72 }, 4: { halign: "right" } } }],
      landscape: true, fileName: pdfFileName("flowbase-payments"),
    };
  });
  const exportRecordPdf = (record) => runPdf("record", () => {
    const kind = kindOf(record);
    const recordPayments = payments.filter((item) => String(item.clientId) === String(record.id)).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const recordActivity = activity.filter((item) => String(item.clientId) === String(record.id));
    const owner = kind === "business" && record.parentId ? nameOf(record.parentId) : "";
    const owned = kind === "client" ? businesses.filter((b) => String(b.parentId) === String(record.id)).map((b) => b.name) : [];
    const details = [["Type", KIND_LABEL[kind]], ["Contact", record.contact && record.contact !== "New contact" ? record.contact : ""], ["Email", record.email || ""], ["Phone", record.phone || ""], ["Service", record.service || ""], ["Industry", record.industry || ""], ["Owned by", kind === "business" ? owner || "Stands alone" : ""], ["Businesses", owned.join(", ")], ["Added", record.date || ""]].filter(([, value]) => value);
    const sections = [{ title: "Details", columns: ["", ""], hideHead: true, rows: details, columnStyles: { 0: { cellWidth: 110, fontStyle: "bold" } } },
      { title: "Payments", columns: ["Date", "Service or reason", "Amount", "Status"], rows: recordPayments.map((item) => [pdfDate(item.date), item.service || "", money(item.amount, item.currency || workspaceCurrency), item.status || ""]), columnStyles: { 2: { halign: "right" } } },
      { title: "Activity", note: recordActivity.length > 60 ? "Latest 60 entries" : "", columns: ["Date", "What happened", "Details"], rows: recordActivity.slice(0, 60).map((item) => [pdfDate(item.createdAt), item.title || "", item.note || ""]) }];
    if (record.about) sections.splice(1, 0, { title: "Notes", columns: ["Notes"], hideHead: true, rows: [[record.about]] });
    return {
      title: record.name, subtitle: `${KIND_LABEL[kind]} summary`,
      summary: [{ label: "Paid", value: formatCurrencyTotals(recordPayments.filter((i) => i.status === "Paid"), workspaceCurrency) }, { label: "Expected", value: formatCurrencyTotals(recordPayments.filter((i) => i.status === "Expected"), workspaceCurrency) }, { label: "Overdue", value: formatCurrencyTotals(recordPayments.filter((i) => i.status === "Overdue"), workspaceCurrency) }, { label: "Activity entries", value: recordActivity.length }],
      sections, fileName: pdfFileName(`${record.name}-summary`),
    };
  });
  const pdfLabel = (which, label) => (pdfBusy === which ? "Making PDF…" : label);
  const clientTasks = tasks.filter((task) => accounts.some((client) => String(task.clientId) === String(client.id) || task.lead === client.name));

  return <main className="workspace-page">
    <section className="workspace-heading panel"><div><span className="workspace-eyebrow">YOUR BUSINESS HUB</span><h1>Workspace</h1><p>Move opportunities forward and keep client work together.</p></div><div className="workspace-heading-actions"><Link href="/tasks" className="workspace-action secondary"><Icon name="tasks" size={15}/>All tasks</Link><Link href="/calendar" className="workspace-action secondary"><Icon name="calendar" size={15}/>Calendar</Link><button className="workspace-action" type="button" onClick={() => { setView(tab === "Businesses" ? "Businesses" : "Clients"); setShowClientForm(true); }}><Icon name="plus" size={15}/>{tab === "Businesses" ? "Add business" : "Add client"}</button></div></section>
    <nav className="workspace-tabs" aria-label="Workspace sections">{tabs.map((item) => <button key={item} type="button" className={tab === item ? "active" : ""} aria-current={tab === item ? "page" : undefined} onClick={() => setView(item)}>{item}{item === "Leads" && <small>{prospects.length}</small>}{item === "Clients" && <small>{clients.length}</small>}{item === "Businesses" && <small>{businesses.length}</small>}</button>)}</nav>

    {tab === "Overview" && <section className="workspace-overview">
      <div className="workspace-metrics"><article><span>ACTIVE CLIENTS</span><b>{clients.length}</b><small>{businesses.length} {businesses.length === 1 ? "business" : "businesses"}</small></article><article><span>OPEN LEADS</span><b>{prospects.length}</b></article><article><span>CLIENT TASKS</span><b>{clientTasks.filter((task) => !task.completed).length}</b></article><article><span>PAYMENTS RECORDED</span><b>{received}</b><small>Marked as received</small></article></div>
      <div className="workspace-overview-grid"><section className="workspace-panel"><header><div><h2>Current clients and businesses</h2><p>Open a record to see its work history.</p></div><button type="button" onClick={() => setView("Clients")}>View all <Icon name="arrow" size={14}/></button></header>{accounts.slice(0, 5).map((client) => <button type="button" className="workspace-client-row" key={client.id} onClick={() => { setTab(isBusinessRecord(client) ? "Businesses" : "Clients"); setSelectedClient(client); }}><span className="workspace-client-avatar">{client.initials}</span><span><b>{client.name}</b><small>{[isBusinessRecord(client) ? "Business" : "", client.service || client.contact || "Client account"].filter(Boolean).join(" · ")}</small></span><Icon name="chevron" size={14}/></button>)}{accounts.length === 0 && <div className="workspace-empty"><Icon name="briefcase" size={23}/><b>No clients added yet</b><span>Add an existing client or convert a won lead into a client record.</span><button type="button" onClick={() => { setTab("Clients"); setShowClientForm(true); }}>Add existing client</button></div>}</section><section className="workspace-panel"><header><div><h2>Recent client activity</h2><p>Notes and work updates across your clients.</p></div></header>{activity.filter((item) => accounts.some((client) => String(client.id) === String(item.clientId))).slice(0, 6).map((item) => { const client = accounts.find((record) => String(record.id) === String(item.clientId)); return <article className="workspace-activity-row" key={item.id}><i/><div><b>{item.title}</b><small>{[client?.name || "Client", item.note].filter(Boolean).join(" · ")}</small></div><time>{new Date(item.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</time></article>; })}{activity.filter((item) => accounts.some((client) => String(client.id) === String(item.clientId))).length === 0 && <div className="workspace-empty compact"><Icon name="note" size={22}/><b>No activity recorded</b><span>Client work updates will appear here.</span></div>}</section></div>
    </section>}

    {tab === "Pipeline" && <PipelineBoard />}
    {tab === "Leads" && <LeadsTable />}

    {(tab === "Clients" || tab === "Businesses") && <section className="workspace-panel workspace-clients-panel">
      {selectedClient ? <><header><div><button type="button" className="workspace-back" onClick={() => setSelectedClient(null)}>← {tab}</button><h2>{selectedClient.name}</h2><p>{selectedClient.contact && selectedClient.contact !== "New contact" ? selectedClient.contact : KIND_LABEL[selectedKind]}{selectedClient.email ? ` · ${selectedClient.email}` : ""}{selectedClient.phone ? ` · ${selectedClient.phone}` : ""}</p></div><div className="row-edit-actions client-head-actions"><button type="button" className="whatsapp-button" onClick={() => openWhatsApp(selectedClient)}><Icon name="chat" size={13}/> WhatsApp</button><button type="button" onClick={() => exportRecordPdf(selectedClient)} disabled={Boolean(pdfBusy)}><Icon name="download" size={13}/> {pdfLabel("record", "PDF")}</button><button type="button" onClick={() => editClient(selectedClient)}><Icon name={canEdit ? "pencil" : "lock"} size={13}/> {canEdit ? `Edit ${selectedKind}` : "Ask to edit"}</button><button type="button" onClick={() => setSelectedClient(null)}>Close</button></div></header><div className="client-record-grid">{selectedKind === "business" ? <article className="client-record-card"><span>OWNED BY</span><b>{selectedOwner ? <button type="button" className="client-owner-link" onClick={() => { setTab("Clients"); setSelectedClient(selectedOwner); }}>{selectedOwner.name}</button> : "Stands alone"}</b><small>Business · added {selectedClient.date || "recently"}</small></article> : <article className="client-record-card"><span>STATUS</span><b>Current client</b><small>Added {selectedClient.date || "recently"}</small></article>}<article className="client-record-card"><span>SERVICE</span><b>{selectedClient.service || "Add service details"}</b><small>{selectedClient.about || "Keep service notes and context here."}</small></article><article className="client-record-card"><span>PAYMENTS RECORDED</span><b>{formatCurrencyTotals(selectedReceived, workspaceCurrency)}</b><small>{selectedPayments.length} payment {selectedPayments.length === 1 ? "entry" : "entries"}{selectedClient.value ? ` · estimated ${money(selectedClient.value, workspaceCurrency)}` : ""}</small></article></div>{selectedKind === "client" && <section className="client-businesses"><header><h3>Businesses</h3><button type="button" className="workspace-action secondary" onClick={() => { const ownerId = selectedClient.id; setView("Businesses"); setDraft({ ...BLANK_ACCOUNT, parentId: ownerId }); setShowClientForm(true); }}><Icon name="plus" size={13}/>Add business</button></header>{ownedBusinesses.map((business) => <button type="button" className="workspace-client-row" key={business.id} onClick={() => { setTab("Businesses"); setSelectedClient(business); }}><span className="workspace-client-avatar">{business.initials}</span><span><b>{business.name}</b><small>{business.service || business.industry || "Business"}</small></span><Icon name="chevron" size={14}/></button>)}{ownedBusinesses.length === 0 && <p className="workspace-muted">No businesses yet. Add the companies this client owns, or link an existing business from its Edit form.</p>}</section>}<form className="client-work-form" onSubmit={addWorkNote}><label htmlFor="client-work-note">Log work, change, or {selectedKind} update</label><textarea id="client-work-note" value={workNote} onChange={(event) => setWorkNote(event.target.value)} placeholder="For example: website downtime investigated; plugin updated; email campaign prepared."/><button type="submit" className="workspace-action"><Icon name="plus" size={14}/>Add to activity</button></form>

        <div className="client-record-lower">
          {/* LEFT COLUMN: activity list on top, Clear activity button in its own row underneath */}
          <div className="client-activity-column">
            <section>
              <h3>Activity history</h3>
              {selectedActivity.map((item) => editingActivity?.id === item.id ? <form className="workspace-activity-row inline-edit-form" key={item.id} onSubmit={saveActivity}><label>Title<input value={editingActivity.title} onChange={(event) => setEditingActivity({ ...editingActivity, title: event.target.value })}/></label><label>Details<textarea required value={editingActivity.note} onChange={(event) => setEditingActivity({ ...editingActivity, note: event.target.value })}/></label><div className="inline-edit-buttons"><button type="button" onClick={() => setEditingActivity(null)}>Cancel</button><button type="submit">Save entry</button></div></form> : <article className="workspace-activity-row" key={item.id}><i/><div><b>{item.title}</b><small>{item.note}</small></div><time>{new Date(item.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}</time>{["work", "note"].includes(item.type) && <span className="row-edit-actions"><button type="button" onClick={() => startActivityEdit(item)} aria-label="Edit activity entry">Edit</button><button type="button" className="danger" onClick={() => deleteActivity(item)} aria-label="Delete activity entry">Delete</button></span>}</article>)}
              {selectedActivity.length === 0 && <p className="workspace-muted">No work has been logged for this {selectedKind}.</p>}
            </section>
            {selectedActivity.length > 0 && (
              <div className="client-activity-actions">
                <button type="button" className="client-clear-activity" onClick={clearClientActivity}>Clear activity</button>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: upcoming work (unchanged) */}
          <section><h3>Upcoming work</h3>{clientTasks.filter((task) => task.clientId === selectedClient.id || task.lead === selectedClient.name).map((task) => <article className="client-mini-task" key={task.id}><Icon name="tasks" size={15}/><span><b>{task.title}</b><small>{task.due || task.date || "No due date"}</small></span></article>)}{clientTasks.filter((task) => task.clientId === selectedClient.id || task.lead === selectedClient.name).length === 0 && <p className="workspace-muted">Tasks for this {selectedKind} will appear here when assigned.</p>}<Link href="/tasks" className="workspace-inline-link">Open all tasks <Icon name="arrow" size={13}/></Link><h3 className="client-payments-title">Payments</h3>{selectedPayments.length ? <div className="payments-table client-payments-table">{selectedPayments.map((payment) => paymentRow(payment, false))}</div> : <p className="workspace-muted">No payments recorded for this {selectedKind} yet.</p>}</section>
        </div></> : <><header><div><h2>{tab}</h2><p>{accountKind === "business" ? "Companies you work for, on their own or owned by one of your clients." : "People you work for, with their work and businesses kept together."}</p></div><div className="workspace-panel-actions"><button type="button" className="workspace-action secondary" onClick={exportAccountsPdf} disabled={Boolean(pdfBusy) || !accountList.length}><Icon name="download" size={14}/>{pdfLabel("accounts", "Export PDF")}</button><button type="button" className="workspace-action" onClick={() => { setDraft(BLANK_ACCOUNT); setShowClientForm((value) => !value); }}><Icon name="plus" size={14}/>{accountKind === "business" ? "Add business" : "Add existing client"}</button></div></header>{showClientForm && <form className="workspace-client-form" onSubmit={addClient}><label>{accountKind === "business" ? "Business name" : "Client name"}<input required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder={accountKind === "business" ? "e.g. Greenleaf Haulage" : "Client name"}/></label><label>{accountKind === "business" ? "Contact person" : "Contact name"}<input value={draft.contact} onChange={(event) => setDraft({ ...draft, contact: event.target.value })} placeholder="Primary contact"/></label>{accountKind === "business" && <label>Owned by<select value={draft.parentId} onChange={(event) => setDraft({ ...draft, parentId: event.target.value })}><option value="">Stands alone</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label>}<label>Email<input type="email" value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} placeholder="name@company.com"/></label><label>Phone number<input type="tel" value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} placeholder="+234 801 234 5678"/></label><label>Estimated value<input type="number" min="0" step="0.01" value={draft.value} onChange={(event) => setDraft({ ...draft, value: event.target.value })} placeholder="0.00"/></label><label>Current service<input value={draft.service} onChange={(event) => setDraft({ ...draft, service: event.target.value })} placeholder="Website care, email marketing…"/></label><label className="wide">Notes<textarea value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} placeholder="Existing context, work in progress, or client preferences"/></label><div className="workspace-form-actions"><button type="button" onClick={() => setShowClientForm(false)}>Cancel</button><button type="submit" className="workspace-action">{accountKind === "business" ? "Save business" : "Save client"}</button></div></form>}<div className="workspace-client-grid">{accountList.map((client) => <article className="workspace-client-card-wrap" key={client.id}><button type="button" className="workspace-client-card" onClick={() => setSelectedClient(client)}><span className="workspace-client-avatar">{client.initials}</span><span><b>{client.name}</b><small>{client.contact || KIND_LABEL[accountKind]}{client.email ? ` · ${client.email}` : ""}</small><small>{accountKind === "business" ? (client.parentId && nameOf(client.parentId) ? `Owned by ${nameOf(client.parentId)}` : "Stands alone") : (() => { const count = businesses.filter((item) => String(item.parentId) === String(client.id)).length; return [client.service || "No active service recorded", count ? `${count} ${count === 1 ? "business" : "businesses"}` : ""].filter(Boolean).join(" · "); })()}</small></span><i>Active</i><Icon name="arrow" size={15}/></button><div className="workspace-client-actions"><button className="workspace-client-remove" type="button" onClick={() => editClient(client)} aria-label={`Edit ${client.name}`}>Edit</button><button className="workspace-client-remove" type="button" onClick={() => archiveClient(client)} aria-label={`Archive ${client.name}`}>Archive</button><button className="workspace-client-remove" type="button" onClick={() => deleteClient(client)} aria-label={`Delete ${client.name}`}>Delete</button></div></article>)}</div>{accountList.length === 0 && !showClientForm && <div className="workspace-empty"><Icon name="briefcase" size={24}/><b>{accountKind === "business" ? "No businesses yet" : "No clients yet"}</b><span>{accountKind === "business" ? "Add a business directly, add one from a client's page, or mark a lead as Won as business." : "Add a current client directly, or move a lead to Won in the Pipeline."}</span><button type="button" onClick={() => setShowClientForm(true)}>{accountKind === "business" ? "Add business" : "Add existing client"}</button></div>}</>}
    </section>}

    {tab === "Payments" && <section className="workspace-panel workspace-payments-panel"><header><div><h2>Payments</h2><p>Keep payment records for leads, clients and businesses, whether received manually or captured from a connected source.</p></div>{payments.length > 0 && <div className="workspace-panel-actions"><button type="button" className="workspace-action secondary" onClick={exportPaymentsPdf} disabled={Boolean(pdfBusy)}><Icon name="download" size={14}/>{pdfLabel("payments", "Export PDF")}</button><button type="button" className="workspace-action secondary" onClick={clearPayments}>Clear payments</button></div>}</header><div className="payment-capture-options"><article className="payment-option active"><span className="payment-option-icon"><Icon name="note" size={18}/></span><div><b>Manual entry</b><small>Record payments made outside Flowbase.</small></div><strong>Ready</strong></article><article className="payment-option"><span className="payment-option-icon"><Icon name="mail" size={18}/></span><div><b>Automatic capture</b><small>Import payment confirmations from a connected payment provider or billing email.</small></div><button type="button" onClick={() => setNotice("Automatic capture needs an email or payment-provider connection and backend credentials. The record structure is ready for that connection.")}>Connection setup</button></article></div><form className="workspace-client-form payment-form" onSubmit={addPayment}><label>Lead, client or business<select required value={paymentDraft.clientId} onChange={(event) => setPaymentDraft({ ...paymentDraft, clientId: event.target.value })}><option value="">Choose a record</option>{leads.map((record) => <option key={record.id} value={record.id}>{record.name} · {KIND_LABEL[kindOf(record)]}</option>)}</select></label><label>Service or reason<input value={paymentDraft.service} onChange={(event) => setPaymentDraft({ ...paymentDraft, service: event.target.value })} placeholder="Website maintenance"/></label><label>Amount<input type="number" min="0.01" step="0.01" required value={paymentDraft.amount} onChange={(event) => setPaymentDraft({ ...paymentDraft, amount: event.target.value })} placeholder="0.00"/></label><label>Currency<select value={paymentDraft.currency} onChange={(event) => setPaymentDraft({ ...paymentDraft, currency: event.target.value })}>{CURRENCIES.map((currency) => <option key={currency.code} value={currency.code}>{currency.code}</option>)}</select></label><label>Status<select value={paymentDraft.status} onChange={(event) => setPaymentDraft({ ...paymentDraft, status: event.target.value })}><option>Paid</option><option>Expected</option><option>Overdue</option></select></label><label>Date<input type="date" value={paymentDraft.date} onChange={(event) => setPaymentDraft({ ...paymentDraft, date: event.target.value })}/></label><div className="workspace-form-actions"><button type="submit" className="workspace-action"><Icon name="plus" size={14}/>Record payment</button></div></form><div className="payments-table"><div className="payments-row payments-head"><span>RECORD</span><span>SERVICE</span><span>DATE</span><span>AMOUNT</span><span>STATUS / SOURCE</span></div>{payments.map((payment) => paymentRow(payment))}{payments.length === 0 && <div className="workspace-empty compact"><Icon name="note" size={22}/><b>No payment records</b><span>Manual entries and connected-source captures will appear here.</span></div>}</div></section>}
    {notice && <p className="workspace-notice workspace-toast" role="status">{notice}<button type="button" onClick={() => setNotice("")}>Dismiss</button></p>}
  </main>;
}
