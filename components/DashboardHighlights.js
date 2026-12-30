"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Icon from "@/components/Icons";
import { localDateKey, readTasks, syncTaskCalendar, TASKS_EVENT, writeTasks } from "@/lib/tasks";
import { LEADS_EVENT, readLeads, isLeadRecord, writeLeads } from "@/lib/leads";
import { telLink, whatsappLink } from "@/lib/phone";
import { askForEditAccess, useAccess } from "@/components/EditAccess";
import { formatCurrency, useWorkspaceCurrency } from "@/lib/currency";

const CALENDAR_KEY = "flowbase:calendar:v2";
const COLORS = { Call: "#58c8f0", "Follow-up": "#9b82ff", Proposal: "#f4bb4d", Review: "#f4bb4d", Task: "#f4bb4d" };
const pad = (value) => String(value).padStart(2, "0");

function timeLabel(time) {
  const [hour, minute] = String(time || "09:00").split(":").map(Number);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return time || "";
  return `${hour % 12 || 12}:${pad(minute)} ${hour >= 12 ? "PM" : "AM"}`;
}

const mine = (owner) => !owner || owner === "You";
const shortDay = (key) => new Date(`${key}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const addDays = (key, days) => { const date = new Date(`${key}T12:00:00`); date.setDate(date.getDate() + days); return localDateKey(date); };

// Everything that needs you today: overdue work, follow-ups due, and today's schedule.
function readToday() {
  const today = localDateKey();
  let events = [];
  try {
    const saved = JSON.parse(window.localStorage.getItem(CALENDAR_KEY) || "[]");
    if (Array.isArray(saved)) events = saved.filter((item) => item && !item.taskId && !String(item.id).startsWith("task-") && item.date === today);
  } catch {}
  const tasks = readTasks().filter((task) => task && !task.completed && task.due && task.due <= today && mine(task.owner));
  const followUps = readLeads().filter((lead) => isLeadRecord(lead) && !lead.archived && lead.followUpDate && lead.followUpDate <= today && mine(lead.owner));

  const overdue = [
    ...tasks.filter((task) => task.due < today).map((task) => ({ type: "task", id: `t-${task.id}`, task, sortKey: task.due })),
    ...followUps.filter((lead) => lead.followUpDate < today).map((lead) => ({ type: "followup", id: `f-${lead.id}`, lead, sortKey: lead.followUpDate })),
  ].sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  const dueFollowUps = followUps.filter((lead) => lead.followUpDate === today).map((lead) => ({ type: "followup", id: `f-${lead.id}`, lead }));
  const schedule = [
    ...events.map((event) => ({ type: "event", id: `e-${event.id}`, event, time: event.time || "09:00" })),
    ...tasks.filter((task) => task.due === today).map((task) => ({ type: "task", id: `t-${task.id}`, task, time: task.time || "09:00" })),
  ].sort((a, b) => String(a.time).localeCompare(String(b.time)));
  return { today, overdue, dueFollowUps, schedule, counts: { followUps: followUps.length, tasks: tasks.length, events: events.length } };
}

const EMPTY_TODAY = { today: "", overdue: [], dueFollowUps: [], schedule: [], counts: { followUps: 0, tasks: 0, events: 0 } };
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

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
  const [data, setData] = useState(EMPTY_TODAY);
  const [showAll, setShowAll] = useState(false);
  const [notice, setNotice] = useState("");
  const [dateLabel, setDateLabel] = useState("");
  const { canEdit } = useAccess();

  useEffect(() => {
    const refresh = () => setData(readToday());
    refresh();
    setDateLabel(new Date().toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }));
    const events = [TASKS_EVENT, LEADS_EVENT, "flowbase:calendar-updated", "flowbase:records-ready", "storage"];
    events.forEach((name) => window.addEventListener(name, refresh));
    const timer = window.setInterval(refresh, 60000);
    return () => { events.forEach((name) => window.removeEventListener(name, refresh)); window.clearInterval(timer); };
  }, []);

  const completeTask = (task) => {
    const updated = readTasks().map((item) => item.id === task.id ? { ...item, completed: true } : item);
    writeTasks(updated);
    syncTaskCalendar(updated);
    setNotice(`Done: ${task.title}`);
  };
  const moveFollowUp = async (lead, nextDate) => {
    if (!canEdit) { setNotice(await askForEditAccess("this lead")); return; }
    const updated = readLeads().map((item) => item.id === lead.id ? { ...item, followUpDate: nextDate, followUp: nextDate ? shortDay(nextDate) : "Not scheduled" } : item);
    writeLeads(updated);
    setNotice(nextDate ? `${lead.name} moved to ${shortDay(nextDate)}` : `Follow-up with ${lead.name} done`);
  };

  const rows = [
    ...data.overdue.map((item) => ({ ...item, group: "Overdue" })),
    ...data.dueFollowUps.map((item) => ({ ...item, group: "Follow-ups" })),
    ...data.schedule.map((item) => ({ ...item, group: "Schedule" })),
  ];
  const visible = showAll ? rows : rows.slice(0, 7);
  const { followUps, tasks, events } = data.counts;
  const summary = rows.length ? [followUps && plural(followUps, "follow-up"), tasks && plural(tasks, "task"), events && plural(events, "event")].filter(Boolean).join(" · ") : "";

  const renderRow = (item) => {
    if (item.type === "task") {
      const { task } = item;
      return <li key={item.id} className="today-row">
        <label className="task-check today-check"><input type="checkbox" onChange={() => completeTask(task)} aria-label={`Complete ${task.title}`} /><span /></label>
        <Link href="/tasks" className="today-main"><b>{task.title}</b><small>{[task.due < data.today ? `Was due ${shortDay(task.due)}` : timeLabel(task.time), task.lead].filter(Boolean).join(" · ")}</small></Link>
        <span className="tag">Task</span>
      </li>;
    }
    if (item.type === "event") {
      const { event } = item;
      return <li key={item.id} className="today-row">
        <span className="today-time">{timeLabel(event.time)}</span>
        <Link href="/calendar" className="today-main"><b>{event.title}</b>{(event.lead || event.description) && <small>{[event.lead, event.description].filter(Boolean).join(" · ")}</small>}</Link>
        <span className="tag" style={{ color: COLORS[event.kind] || undefined }}>{event.kind || "Event"}</span>
      </li>;
    }
    const { lead } = item;
    const call = telLink(lead.phone);
    const chat = whatsappLink(lead.phone);
    return <li key={item.id} className="today-row is-followup">
      <span className="lead-avatar today-avatar">{lead.initials}</span>
      <Link href={`/leads?open=${encodeURIComponent(lead.id)}`} className="today-main"><b>{lead.name}</b><small>{[lead.followUpDate < data.today ? `Follow-up was due ${shortDay(lead.followUpDate)}` : "Follow up today", lead.contactName || (lead.contact !== "New contact" ? lead.contact : ""), lead.stage].filter(Boolean).join(" · ")}</small></Link>
      <span className="today-actions">
        {call && <a href={call} aria-label={`Call ${lead.name}`} title="Call">Call</a>}
        {chat && <a href={chat} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${lead.name}`} title="WhatsApp">WhatsApp</a>}
        <button type="button" onClick={() => moveFollowUp(lead, addDays(data.today, 1))} title="Move to tomorrow">Tomorrow</button>
        <button type="button" className="is-done" onClick={() => moveFollowUp(lead, "")} title="Mark this follow-up done">Done</button>
      </span>
    </li>;
  };

  let lastGroup = "";
  return (
    <section className="panel agenda today-panel" id="today">
      <div className="card-head"><div><h2>Today</h2><small>{dateLabel}{summary ? ` · ${summary}` : ""}</small></div><Link href="/calendar" className="head-link">View calendar</Link></div>
      {notice && <p className="today-notice" role="status">{notice}</p>}
      <ul className="today-list">
        {visible.map((item) => {
          const heading = item.group !== lastGroup ? item.group : "";
          lastGroup = item.group;
          return [heading && <li key={`h-${heading}`} className={`today-group${heading === "Overdue" ? " is-overdue" : ""}`}>{heading}</li>, renderRow(item)];
        })}
        {rows.length === 0 && <li className="dashboard-empty"><span className="act-icon indigo"><Icon name="checkCircle" size={15} /></span><div><b>You’re all clear today</b><small>Follow-ups, tasks and events due today will appear here.</small></div></li>}
      </ul>
      {rows.length > 7 && <button type="button" className="head-link today-more" onClick={() => setShowAll((value) => !value)}>{showAll ? "Show less" : `Show all ${rows.length}`}</button>}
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
