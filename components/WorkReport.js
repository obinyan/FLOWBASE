"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Icon from "@/components/Icons";
import { LEADS_EVENT, readLeads } from "@/lib/leads";
import { localDateKey, readTasks, TASKS_EVENT } from "@/lib/tasks";
import { PROJECTS_EVENT, SUPPORT_EVENT, hoursBetween, readProjects, readRequests } from "@/lib/work";

const RANGES = { "Last 7 days": 7, "Last 30 days": 30, "Last 90 days": 90 };
const fmtHours = (h) => (h === null || Number.isNaN(h) ? "—" : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h < 10 ? h.toFixed(1).replace(/\.0$/, "") : Math.round(h)} h` : `${Math.round(h / 24)} days`);
const average = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/** Work reports: tasks done and overdue, workload per person, work per client or business, time to finish, support. */
export default function WorkReport({ onExportRows }) {
  const [range, setRange] = useState("Last 30 days");
  const [data, setData] = useState({ tasks: [], projects: [], requests: [], leads: [] });
  useEffect(() => {
    const load = () => setData({ tasks: readTasks(), projects: readProjects(), requests: readRequests(), leads: readLeads() });
    load();
    const events = [TASKS_EVENT, PROJECTS_EVENT, SUPPORT_EVENT, LEADS_EVENT, "flowbase:records-ready", "storage"];
    events.forEach((e) => window.addEventListener(e, load));
    return () => events.forEach((e) => window.removeEventListener(e, load));
  }, []);

  const today = localDateKey();
  const days = RANGES[range];
  const from = new Date(); from.setHours(0, 0, 0, 0); from.setDate(from.getDate() - days + 1);
  const fromKey = localDateKey(from);
  const inRange = (iso) => iso && iso.slice(0, 10) >= fromKey;

  const report = useMemo(() => {
    const { tasks, projects, requests } = data;
    const doneInRange = tasks.filter((t) => t.completed && inRange(t.completedAt || ""));
    const open = tasks.filter((t) => !t.completed);
    const overdue = open.filter((t) => t.due && t.due < today);
    const finishHours = doneInRange.map((t) => hoursBetween(t.createdAt, t.completedAt)).filter((h) => h !== null);
    const onTime = doneInRange.filter((t) => !t.due || (t.completedAt || "").slice(0, 10) <= t.due).length;

    const people = [...new Set(tasks.map((t) => t.owner || "Unassigned"))].map((name) => {
      const mine = tasks.filter((t) => (t.owner || "Unassigned") === name);
      return {
        name,
        open: mine.filter((t) => !t.completed).length,
        overdue: mine.filter((t) => !t.completed && t.due && t.due < today).length,
        done: mine.filter((t) => t.completed && inRange(t.completedAt || "")).length,
        avg: average(mine.filter((t) => t.completed && inRange(t.completedAt || "")).map((t) => hoursBetween(t.createdAt, t.completedAt)).filter((h) => h !== null)),
        requests: requests.filter((r) => r.owner === name && r.status !== "resolved").length,
      };
    }).sort((a, b) => b.open - a.open || b.done - a.done);

    const clients = new Map();
    const bump = (id, name, field, by = 1) => {
      if (!id && !name) return;
      const key = id || name;
      if (!clients.has(key)) clients.set(key, { id, name: name || "Client", open: 0, done: 0, overdue: 0, projects: 0, requests: 0 });
      clients.get(key)[field] += by;
    };
    tasks.forEach((t) => {
      const id = t.clientId || ""; const name = t.lead || "";
      if (!id && !name) return;
      if (t.completed) { if (inRange(t.completedAt || "")) bump(id, name, "done"); } else bump(id, name, "open");
      if (!t.completed && t.due && t.due < today) bump(id, name, "overdue");
    });
    projects.filter((p) => p.status === "active").forEach((p) => bump(p.clientId, p.client, "projects"));
    requests.filter((r) => r.status !== "resolved").forEach((r) => bump(r.clientId, r.client, "requests"));
    const clientRows = [...clients.values()].sort((a, b) => (b.open + b.requests + b.projects) - (a.open + a.requests + a.projects)).slice(0, 12);

    const projectRows = projects.filter((p) => p.status === "active").map((p) => {
      const mine = tasks.filter((t) => t.projectId === p.id);
      const done = mine.filter((t) => t.completed).length;
      return { ...p, total: mine.length, done, overdue: mine.filter((t) => !t.completed && t.due && t.due < today).length, percent: mine.length ? Math.round((done / mine.length) * 100) : 0, late: p.dueDate && p.dueDate < today };
    });

    const reqInRange = requests.filter((r) => inRange(r.openedAt || ""));
    const firstResponse = average(reqInRange.map((r) => hoursBetween(r.openedAt, r.firstResponseAt)).filter((h) => h !== null));
    const resolveTime = average(reqInRange.map((r) => hoursBetween(r.openedAt, r.resolvedAt)).filter((h) => h !== null));

    // tasks finished per day (or week) for the bar chart
    const buckets = days <= 30 ? days : Math.ceil(days / 7);
    const step = days <= 30 ? 1 : 7;
    const bars = Array.from({ length: buckets }, (_, i) => {
      const start = new Date(from); start.setDate(from.getDate() + i * step);
      const end = new Date(start); end.setDate(start.getDate() + step);
      const s = localDateKey(start); const e = localDateKey(end);
      return { label: start.toLocaleDateString("en-US", { month: "short", day: "numeric" }), count: doneInRange.filter((t) => { const k = (t.completedAt || "").slice(0, 10); return k >= s && k < e; }).length };
    });

    return { doneCount: doneInRange.length, open: open.length, overdue: overdue.length, avgFinish: average(finishHours), onTimeRate: doneInRange.length ? Math.round((onTime / doneInRange.length) * 100) : null, people, clientRows, projectRows, reqOpened: reqInRange.length, firstResponse, resolveTime, reqOpen: requests.filter((r) => r.status !== "resolved").length, bars };
  }, [data, fromKey, today]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    onExportRows?.([
      ["Work report", range],
      ["Tasks done", report.doneCount], ["Open tasks", report.open], ["Overdue tasks", report.overdue],
      ["Average time to finish", fmtHours(report.avgFinish)], ["Done on time", report.onTimeRate === null ? "—" : `${report.onTimeRate}%`],
      ["Support requests opened", report.reqOpened], ["Average first response", fmtHours(report.firstResponse)], ["Average time to resolve", fmtHours(report.resolveTime)],
      [], ["Person", "Open", "Overdue", "Done", "Avg. time to finish", "Open requests"],
      ...report.people.map((p) => [p.name, p.open, p.overdue, p.done, fmtHours(p.avg), p.requests]),
      [], ["Client or business", "Open tasks", "Overdue", "Done", "Active projects", "Open requests"],
      ...report.clientRows.map((c) => [c.name, c.open, c.overdue, c.done, c.projects, c.requests]),
    ]);
  }, [report, range, onExportRows]);

  const maxBar = Math.max(1, ...report.bars.map((b) => b.count));
  const maxLoad = Math.max(1, ...report.people.map((p) => p.open));

  return <div className="wm-report">
    <section className="reports-overview"><div className="reports-overview-top"><div><span className="reports-eyebrow">WORK OVERVIEW</span><h2>How the work is going</h2><p>Tasks, projects and support requests for the {range.toLowerCase()}.</p></div>
      <div className="reports-range-control"><Icon name="clock" size={15} /><select value={range} onChange={(e) => setRange(e.target.value)} aria-label="Work report date range">{Object.keys(RANGES).map((r) => <option key={r}>{r}</option>)}</select><Icon name="chevron" size={12} /></div></div>
      <div className="reports-stats">
        <article className="report-stat" style={{ "--report-stat-color": "#53d5aa" }}><span>TASKS DONE</span><strong>{report.doneCount}</strong></article>
        <article className="report-stat" style={{ "--report-stat-color": "#f4bb4d" }}><span>OVERDUE NOW</span><strong>{report.overdue}</strong></article>
        <article className="report-stat" style={{ "--report-stat-color": "#9477ff" }}><span>AVG. TIME TO FINISH</span><strong>{fmtHours(report.avgFinish)}</strong></article>
        <article className="report-stat" style={{ "--report-stat-color": "#58c8f0" }}><span>DONE ON TIME</span><strong>{report.onTimeRate === null ? "—" : `${report.onTimeRate}%`}</strong></article>
      </div>
    </section>

    <div className="reports-row">
      <section className="report-panel"><header className="report-panel-header"><div><h3>Tasks finished</h3><p>{days <= 30 ? "Per day" : "Per week"} · {report.open} still open</p></div></header>
        <div className="wm-bars" role="img" aria-label={`Tasks finished: ${report.bars.map((b) => `${b.label} ${b.count}`).join(", ")}`}>
          {report.bars.map((b, i) => <div key={i} className="wm-bar" title={`${b.label}: ${b.count}`}><i style={{ height: `${(b.count / maxBar) * 100}%` }} /></div>)}
        </div>
        <div className="wm-bar-labels"><span>{report.bars[0]?.label}</span><span>{report.bars.at(-1)?.label}</span></div>
      </section>
      <section className="report-panel"><header className="report-panel-header"><div><h3>Support</h3><p>Requests opened in this period</p></div><Link href="/support" className="wm-link">Open support <Icon name="arrow" size={12} /></Link></header>
        <dl className="wm-kpis">
          <div><dt>Opened</dt><dd>{report.reqOpened}</dd></div>
          <div><dt>Still open</dt><dd>{report.reqOpen}</dd></div>
          <div><dt>Avg. first response</dt><dd>{fmtHours(report.firstResponse)}</dd></div>
          <div><dt>Avg. time to resolve</dt><dd>{fmtHours(report.resolveTime)}</dd></div>
        </dl>
      </section>
    </div>

    <section className="report-panel"><header className="report-panel-header"><div><h3>Workload per person</h3><p>Open and overdue work, and what each person finished in this period</p></div></header>
      <div className="team-report-scroll"><table className="team-report-table wm-table"><thead><tr><th>PERSON</th><th>OPEN TASKS</th><th>OVERDUE</th><th>DONE</th><th>AVG. TIME TO FINISH</th><th>OPEN REQUESTS</th></tr></thead>
        <tbody>{report.people.length ? report.people.map((p) => <tr key={p.name}><td><b>{p.name}</b><span className="wm-load"><i style={{ width: `${(p.open / maxLoad) * 100}%` }} /></span></td><td>{p.open}</td><td className={p.overdue ? "wm-late" : ""}>{p.overdue}</td><td>{p.done}</td><td>{fmtHours(p.avg)}</td><td>{p.requests}</td></tr>) : <tr><td colSpan={6}>No tasks yet.</td></tr>}</tbody></table></div>
    </section>

    <div className="reports-row">
      <section className="report-panel"><header className="report-panel-header"><div><h3>Work per client or business</h3><p>Who you’re doing the most work for right now</p></div></header>
        <div className="team-report-scroll"><table className="team-report-table wm-table"><thead><tr><th>CLIENT OR BUSINESS</th><th>OPEN</th><th>OVERDUE</th><th>DONE</th><th>PROJECTS</th><th>REQUESTS</th></tr></thead>
          <tbody>{report.clientRows.length ? report.clientRows.map((c) => <tr key={c.id || c.name}><td><b>{c.id ? <Link href={`/leads?open=${c.id}`}>{c.name}</Link> : c.name}</b></td><td>{c.open}</td><td className={c.overdue ? "wm-late" : ""}>{c.overdue}</td><td>{c.done}</td><td>{c.projects}</td><td>{c.requests}</td></tr>) : <tr><td colSpan={6}>No client work yet.</td></tr>}</tbody></table></div>
      </section>
      <section className="report-panel"><header className="report-panel-header"><div><h3>Active projects</h3><p>Progress and overdue tasks</p></div><Link href="/projects" className="wm-link">All projects <Icon name="arrow" size={12} /></Link></header>
        {report.projectRows.length ? <ul className="wm-project-rows">{report.projectRows.map((p) => <li key={p.id}><Link href={`/projects?project=${p.id}`}><b>{p.name}</b><small>{p.client || "Internal"}{p.dueDate ? ` · due ${new Date(`${p.dueDate}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}{p.late ? " · past due" : ""}</small></Link><div className="wm-progress"><i style={{ width: `${p.percent}%` }} /></div><span>{p.done}/{p.total}{p.overdue ? <em className="wm-late"> · {p.overdue} overdue</em> : null}</span></li>)}</ul> : <p className="wm-empty-line">No active projects.</p>}
      </section>
    </div>
  </div>;
}
