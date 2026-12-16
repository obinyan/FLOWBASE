"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Icon from "@/components/Icons";
import { localDateKey, readTasks, TASKS_EVENT } from "@/lib/tasks";
import { LEADS_EVENT, readLeads, isLeadRecord } from "@/lib/leads";
import { formatCurrency, useWorkspaceCurrency } from "@/lib/currency";

const CALENDAR_KEY = "flowbase:calendar:v2";
const COLORS = { Call: "#58c8f0", "Follow-up": "#9b82ff", Proposal: "#f4bb4d", Review: "#f4bb4d", Task: "#f4bb4d" };
const pad = (value) => String(value).padStart(2, "0");

function timeLabel(time) {
  const [hour, minute] = String(time || "09:00").split(":").map(Number);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return time || "";
  return `${hour % 12 || 12}:${pad(minute)} ${hour >= 12 ? "PM" : "AM"}`;
}

// Today's calendar events plus open tasks due today — the same items the Calendar page shows for today.
function readTodayAgenda() {
  const today = localDateKey();
  let events = [];
  try {
    const saved = JSON.parse(window.localStorage.getItem(CALENDAR_KEY) || "[]");
    if (Array.isArray(saved)) events = saved.filter((item) => item && !item.taskId && !String(item.id).startsWith("task-") && item.date === today);
  } catch {}
  const tasks = readTasks()
    .filter((task) => task && !task.completed && task.due === today)
    .map((task) => ({ id: `task-${task.id}`, time: task.time || "09:00", title: task.title, lead: task.lead, description: task.detail, kind: "Task" }));
  return [...events, ...tasks].sort((a, b) => String(a.time).localeCompare(String(b.time)));
}

function readPriorityLeads() {
  return readLeads()
    .filter((lead) => lead.priority && !lead.archived && isLeadRecord(lead))
    .sort((a, b) => (a.followUpDate || "9999").localeCompare(b.followUpDate || "9999"))
    .slice(0, 4);
}

function useStoredList(read, events) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const refresh = () => setItems(read());
    refresh();
    events.forEach((name) => window.addEventListener(name, refresh));
    return () => events.forEach((name) => window.removeEventListener(name, refresh));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return items;
}

export function TodayAgenda() {
  const items = useStoredList(readTodayAgenda, [TASKS_EVENT, "flowbase:calendar-updated", "flowbase:records-ready", "storage"]);
  const [dateLabel, setDateLabel] = useState("");
  useEffect(() => { setDateLabel(new Date().toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })); }, []);
  return (
    <section className="panel agenda">
      <div className="card-head"><div><h2>Today’s agenda</h2><small>{dateLabel}</small></div><Link href="/calendar" className="head-link">View calendar</Link></div>
      <ol className={`timeline${items.length ? " dash-agenda" : " is-empty"}`}>
        {items.slice(0, 5).map((item) => (
          <li key={item.id}>
            <time>{timeLabel(item.time)}</time>
            <span className="node" style={{ background: COLORS[item.kind] || COLORS.Task, color: COLORS[item.kind] || COLORS.Task }} />
            <Link href="/calendar" className="agenda-row">
              <div><b>{item.title}</b>{(item.lead || item.description) && <small>{[item.lead, item.description].filter(Boolean).join(" · ")}</small>}</div>
              <span className="tag">{item.kind}</span>
            </Link>
          </li>
        ))}
        {items.length > 5 && <li className="dash-agenda-more"><Link href="/calendar" className="head-link">+{items.length - 5} more today</Link></li>}
        {items.length === 0 && <li className="dashboard-empty"><span className="act-icon indigo"><Icon name="calendar" size={15} /></span><div><b>Nothing scheduled today</b><small>Events and tasks due today will appear here.</small></div></li>}
      </ol>
    </section>
  );
}

export function PriorityLeads() {
  const leads = useStoredList(readPriorityLeads, [LEADS_EVENT, "flowbase:records-ready", "storage"]);
  const currency = useWorkspaceCurrency();
  return (
    <section className="panel priority">
      <div className="card-head"><div><h2>Priority leads</h2></div><Link href="/leads" className="head-link">See all <Icon name="arrow" size={15} /></Link></div>
      <ul className={`lead-list${leads.length ? " dash-priority" : ""}`}>
        {leads.map((lead) => (
          <li key={lead.id}>
            <Link href="/leads" className="lead-card">
              <span className="lead-avatar">{lead.initials}</span>
              <div className="lead-body">
                <div className="lead-top"><b>{lead.name}</b><span className="rating">{lead.stage}</span></div>
                <small>{[lead.contactName || lead.contact, lead.source].filter(Boolean).join(" · ")}</small>
                <div className="lead-bottom"><strong>{formatCurrency(lead.value, currency, { maximumFractionDigits: 0 })}</strong><span>Follow-up: {lead.followUp}</span></div>
              </div>
            </Link>
          </li>
        ))}
        {leads.length === 0 && <li className="dashboard-empty"><span className="act-icon teal"><Icon name="leads" size={15} /></span><div><b>No priority leads</b><small>Leads marked for attention will show here.</small></div></li>}
      </ul>
    </section>
  );
}
