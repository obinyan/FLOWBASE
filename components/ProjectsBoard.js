"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Icon from "@/components/Icons";
import { confirmAction } from "@/components/ConfirmDialog";
import { askForEditAccess, useAccess } from "@/components/EditAccess";
import { getTeamData } from "@/lib/backendSync";
import { LEADS_EVENT, readLeads } from "@/lib/leads";
import { localDateKey, readTasks, syncTaskCalendar, taskIsOverdue, TASKS_EVENT, writeTasks } from "@/lib/tasks";
import {
  DEFAULT_STAGES, PROJECTS_EVENT, PROJECT_STATUSES, doneStage, firstStage, newStageId, placeTask,
  projectProgress, readProjects, statusLabel, writeProjects,
} from "@/lib/work";

const fmtDate = (key) => (key ? new Date(`${key}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
const initial = (name) => (name === "You" ? "Y" : String(name || "?").trim().slice(0, 1).toUpperCase() || "?");
const blankProject = { name: "", clientId: "", description: "", owner: "You", startDate: "", dueDate: "", status: "active" };

function useWorkData() {
  const [projects, setProjects] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [team, setTeam] = useState([]);
  useEffect(() => {
    const load = () => { setProjects(readProjects()); setTasks(readTasks()); setAccounts(readLeads().filter((r) => !r.archived)); };
    load();
    const loadTeam = async () => { try { setTeam((await getTeamData()).filter((m) => !m.invitation && m.status === "Active")); } catch {} };
    loadTeam();
    const events = [PROJECTS_EVENT, TASKS_EVENT, LEADS_EVENT, "flowbase:records-ready", "storage"];
    events.forEach((e) => window.addEventListener(e, load));
    window.addEventListener("flowbase:team-updated", loadTeam);
    return () => { events.forEach((e) => window.removeEventListener(e, load)); window.removeEventListener("flowbase:team-updated", loadTeam); };
  }, []);
  return { projects, tasks, accounts, team };
}

export default function ProjectsBoard() {
  const router = useRouter();
  const params = useSearchParams();
  const { projects, tasks, accounts, team } = useWorkData();
  const { canEdit, canAdd, isViewer } = useAccess();
  const [today, setToday] = useState(localDateKey());
  const [view, setView] = useState("active");
  const [mine, setMine] = useState(false);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState(null); // project being created or edited
  const [notice, setNotice] = useState("");
  const openId = params.get("project");
  const clientFilter = params.get("client") || "";
  const project = projects.find((p) => p.id === openId);

  useEffect(() => { const t = window.setInterval(() => setToday(localDateKey()), 60000); return () => window.clearInterval(t); }, []);
  // "New project" from a client's record: /projects?client=<id>&new=1
  useEffect(() => {
    if (params.get("new") === "1" && canAdd) setForm({ ...blankProject, clientId: clientFilter });
  }, [params, clientFilter, canAdd]);

  const owners = useMemo(() => {
    const list = team.map((m) => (m.isCurrent ? "You" : m.name)).filter(Boolean);
    return list.length ? [...new Set(["You", ...list])] : ["You"];
  }, [team]);
  const clientOptions = accounts.filter((r) => r.recordType === "client" || r.recordType === "business" || r.stage === "Won");

  const saveProjects = (next) => writeProjects(next);
  const saveTasks = (next) => { writeTasks(next); syncTaskCalendar(next); };
  const may = async (ownerName, what) => {
    if (canEdit || (!isViewer && ownerName === "You")) return true;
    const message = await askForEditAccess(what);
    if (message) setNotice(message);
    return false;
  };

  const submitProject = async (event) => {
    event.preventDefault();
    if (!form.name.trim()) return;
    const client = accounts.find((r) => String(r.id) === String(form.clientId));
    const values = { ...form, name: form.name.trim(), client: client?.name || "", clientId: client?.id || "" };
    if (form.id) {
      const before = projects.find((p) => p.id === form.id);
      if (!(await may(before?.owner, "this project"))) return;
      saveProjects(projects.map((p) => (p.id === form.id ? { ...p, ...values } : p)));
    } else {
      const created = { ...values, id: crypto.randomUUID(), stages: DEFAULT_STAGES, createdAt: new Date().toISOString() };
      saveProjects([...projects, created]);
      router.push(`/projects?project=${created.id}`);
    }
    setForm(null);
  };

  if (project) {
    return <ProjectBoard project={project} projects={projects} tasks={tasks} owners={owners} today={today} canEdit={canEdit} isViewer={isViewer}
      saveProjects={saveProjects} saveTasks={saveTasks} may={may} notice={notice} setNotice={setNotice}
      onEdit={() => setForm({ ...blankProject, ...project })} form={form} setForm={setForm} submitProject={submitProject} clientOptions={clientOptions} />;
  }

  const term = query.trim().toLowerCase();
  const listed = projects
    .filter((p) => (view === "all" ? p.status !== "archived" : p.status === view))
    .filter((p) => !mine || p.owner === "You")
    .filter((p) => !clientFilter || p.clientId === clientFilter)
    .filter((p) => !term || `${p.name} ${p.client} ${p.description}`.toLowerCase().includes(term))
    .sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || a.name.localeCompare(b.name));
  const projectTasks = tasks.filter((t) => t.projectId && projects.some((p) => p.id === t.projectId && p.status !== "archived"));
  const inProgress = projectTasks.filter((t) => !t.completed).length;
  const overdue = projectTasks.filter((t) => taskIsOverdue(t, today)).length;
  const monthStart = `${today.slice(0, 7)}-01`;
  const finishedThisMonth = projectTasks.filter((t) => t.completed && (t.completedAt || "").slice(0, 10) >= monthStart).length;
  const clientName = clientFilter ? accounts.find((r) => r.id === clientFilter)?.name : "";

  return <div className="tasks-page wm-page">
    {notice && <p className="workspace-notice workspace-toast" role="status">{notice}<button type="button" onClick={() => setNotice("")}>Dismiss</button></p>}
    <section className="tasks-heading panel"><div><h1>Projects</h1><p>Break a client’s work into tasks on a board, with owners and due dates.</p></div>
      <div className="tasks-heading-actions">
        <label className="tasks-top-search"><Icon name="search" size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search projects" aria-label="Search projects" /></label>
        {canAdd && <button type="button" className="tasks-add-button" onClick={() => setForm({ ...blankProject, clientId: clientFilter })}><Icon name="plus" size={16} />New project</button>}
      </div>
    </section>

    <section className="tasks-stats wm-stats">
      <button type="button" className="tasks-stat" style={{ "--task-stat-color": "#9b82ff" }} onClick={() => setView("active")}><span>ACTIVE PROJECTS</span><strong>{projects.filter((p) => p.status === "active").length}</strong><small>{projects.filter((p) => p.status === "on_hold").length} on hold</small></button>
      <article className="tasks-stat" style={{ "--task-stat-color": "#58c8f0" }}><span>OPEN TASKS</span><strong>{inProgress}</strong><small>Across all projects</small></article>
      <article className="tasks-stat" style={{ "--task-stat-color": "#f4bb4d" }}><span>OVERDUE</span><strong>{overdue}</strong><small>{overdue ? "Needs attention" : "All on time"}</small></article>
      <article className="tasks-stat" style={{ "--task-stat-color": "#53d5aa" }}><span>DONE THIS MONTH</span><strong>{finishedThisMonth}</strong><small>Project tasks</small></article>
    </section>

    <section className="tasks-list-panel wm-list">
      <div className="tasks-toolbar">
        <div className="tasks-tabs" role="tablist" aria-label="Project status">
          {[["active", "Active"], ["on_hold", "On hold"], ["done", "Finished"], ["all", "All"]].map(([value, label]) =>
            <button key={value} type="button" role="tab" aria-selected={view === value} className={view === value ? "active" : ""} onClick={() => setView(value)}>{label} <b>{value === "all" ? projects.filter((p) => p.status !== "archived").length : projects.filter((p) => p.status === value).length}</b></button>)}
        </div>
        <label className="wm-check"><input type="checkbox" checked={mine} onChange={() => setMine((v) => !v)} />Only mine</label>
        {clientFilter && <span className="wm-chip">For {clientName || "this record"} <Link href="/projects" aria-label="Show all projects"><Icon name="close" size={12} /></Link></span>}
      </div>
      {listed.length ? <div className="wm-project-grid">{listed.map((p) => {
        const progress = projectProgress(p, tasks);
        const late = tasks.filter((t) => t.projectId === p.id && taskIsOverdue(t, today)).length;
        const dueLate = p.dueDate && p.dueDate < today && p.status === "active";
        return <Link key={p.id} href={`/projects?project=${p.id}`} className="wm-project-card">
          <header><span className={`wm-status s-${p.status}`}>{statusLabel(p.status)}</span>{p.owner && <span className="wm-avatar" title={p.owner}>{initial(p.owner)}</span>}</header>
          <h3>{p.name}</h3>
          <p>{p.client || "No client"}{p.dueDate ? <> · <span className={dueLate ? "wm-late" : ""}>Due {fmtDate(p.dueDate)}</span></> : null}</p>
          <div className="wm-progress" aria-label={`${progress.done} of ${progress.total} tasks done`}><i style={{ width: `${progress.percent}%` }} /></div>
          <footer><span>{progress.done}/{progress.total} tasks done</span>{late > 0 && <span className="wm-late">{late} overdue</span>}</footer>
        </Link>;
      })}</div> : <div className="tasks-empty"><Icon name="dashboard" size={26} /><p>{projects.length ? "No projects match." : "No projects yet. Start one for a client to plan the work on a board."}</p>{canAdd && <button type="button" onClick={() => setForm({ ...blankProject, clientId: clientFilter })}>New project</button>}</div>}
    </section>

    {form && <ProjectForm form={form} setForm={setForm} onSubmit={submitProject} owners={owners} clientOptions={clientOptions} />}
  </div>;
}

function ProjectForm({ form, setForm, onSubmit, owners, clientOptions }) {
  return <div className="pipeline-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setForm(null); }}>
    <section className="pipeline-modal" role="dialog" aria-modal="true" aria-labelledby="project-form-title">
      <header><div><h2 id="project-form-title">{form.id ? "Edit project" : "New project"}</h2><p>{form.id ? "Update the project details." : "It starts with four stages you can rename: To do, In progress, Review and Done."}</p></div><button type="button" aria-label="Close" onClick={() => setForm(null)}><Icon name="close" size={18} /></button></header>
      <form onSubmit={onSubmit}>
        <label>Project name<input required autoFocus maxLength={160} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Website rebuild" /></label>
        <label>Client or business<select value={form.clientId || ""} onChange={(e) => setForm({ ...form, clientId: e.target.value })}><option value="">No client (internal work)</option>{clientOptions.map((r) => <option key={r.id} value={r.id}>{r.name}{r.recordType === "business" ? " (business)" : ""}</option>)}</select></label>
        <label>Description<input data-dictate value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What does done look like?" /></label>
        <div className="pipeline-modal-fields">
          <label>Start date<input type="date" value={form.startDate || ""} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></label>
          <label>Due date<input type="date" value={form.dueDate || ""} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} /></label>
        </div>
        <div className="pipeline-modal-fields">
          <label>Project lead<select value={form.owner || "You"} onChange={(e) => setForm({ ...form, owner: e.target.value })}>{owners.map((o) => <option key={o} value={o}>{o}</option>)}</select></label>
          <label>Status<select value={form.status || "active"} onChange={(e) => setForm({ ...form, status: e.target.value })}>{PROJECT_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
        </div>
        <footer><button type="button" onClick={() => setForm(null)}>Cancel</button><button className="pipeline-add" type="submit"><Icon name={form.id ? "check" : "plus"} size={15} />{form.id ? "Save changes" : "Create project"}</button></footer>
      </form>
    </section>
  </div>;
}

function ProjectBoard({ project, projects, tasks, owners, today, canEdit, isViewer, saveProjects, saveTasks, may, notice, setNotice, onEdit, form, setForm, submitProject, clientOptions }) {
  const router = useRouter();
  const [taskForm, setTaskForm] = useState(null);
  const [stagesOpen, setStagesOpen] = useState(false);
  const [menu, setMenu] = useState(null);
  const [adding, setAdding] = useState(null);
  const [newTitle, setNewTitle] = useState("");
  const [dragId, setDragId] = useState(null);
  const [dropStage, setDropStage] = useState(null);
  const boardRef = useRef(null);
  const mine = tasks.filter((t) => t.projectId === project.id);
  const progress = projectProgress(project, tasks);
  const done = doneStage(project)?.id;

  const canMoveTask = (task) => canEdit || (!isViewer && task.owner === "You");
  const updateTask = (id, makeNext) => saveTasks(tasks.map((t) => (t.id === id ? makeNext(t) : t)));

  const moveTask = async (task, stageId, beforeId = null) => {
    if (!canMoveTask(task)) { if (!(await may(task.owner, "this task"))) return; }
    const column = mine.filter((t) => t.stage === stageId && t.id !== task.id).sort((a, b) => (a.position || 0) - (b.position || 0));
    const index = beforeId ? Math.max(0, column.findIndex((t) => t.id === beforeId)) : column.length;
    column.splice(index, 0, { ...task });
    const positions = new Map(column.map((t, i) => [t.id, i]));
    saveTasks(tasks.map((t) => {
      if (t.id === task.id) return { ...placeTask(t, project, stageId), position: positions.get(t.id) };
      if (positions.has(t.id) && t.position !== positions.get(t.id)) return { ...t, position: positions.get(t.id) };
      return t;
    }));
  };

  const addQuick = (event, stageId) => {
    event.preventDefault();
    if (!newTitle.trim()) return;
    const base = { id: crypto.randomUUID(), title: newTitle.trim(), detail: "", priority: "Medium", due: "", date: "", time: "10:00", owner: "You", lead: project.client || "", clientId: project.clientId || undefined, createdAt: new Date().toISOString(), position: mine.filter((t) => t.stage === stageId).length };
    saveTasks([...tasks, placeTask(base, project, stageId)]);
    setNewTitle("");
  };

  const submitTask = async (event) => {
    event.preventDefault();
    if (!taskForm.title.trim()) return;
    if (taskForm.id) {
      const before = tasks.find((t) => t.id === taskForm.id);
      if (!canMoveTask(before) && !(await may(before?.owner, "this task"))) return;
      updateTask(taskForm.id, (t) => placeTask({ ...t, title: taskForm.title.trim(), detail: taskForm.detail, priority: taskForm.priority, due: taskForm.due, date: taskForm.due, owner: taskForm.owner }, project, taskForm.stage));
    } else {
      const base = { id: crypto.randomUUID(), title: taskForm.title.trim(), detail: taskForm.detail, priority: taskForm.priority, due: taskForm.due, date: taskForm.due, time: "10:00", owner: taskForm.owner, lead: project.client || "", clientId: project.clientId || undefined, createdAt: new Date().toISOString(), position: mine.filter((t) => t.stage === taskForm.stage).length };
      saveTasks([...tasks, placeTask(base, project, taskForm.stage)]);
    }
    setTaskForm(null);
  };

  const removeTask = async (task) => {
    setMenu(null);
    if (!canEdit && !(await may(null, "this task"))) return;
    if (!(await confirmAction({ title: "Delete this task?", message: `“${task.title}” will be removed for everyone. This cannot be undone.`, confirmLabel: "Delete task" }))) return;
    saveTasks(tasks.filter((t) => t.id !== task.id));
  };

  const setStatus = async (status) => {
    if (!(await may(project.owner, "this project"))) return;
    saveProjects(projects.map((p) => (p.id === project.id ? { ...p, status } : p)));
  };

  const deleteProject = async () => {
    setMenu(null);
    if (!canEdit && !(await may(null, "this project"))) return;
    if (!(await confirmAction({ title: "Delete this project?", message: `“${project.name}” and its ${mine.length} task${mine.length === 1 ? "" : "s"} will be removed for everyone. This cannot be undone. To keep them, archive the project instead.`, confirmLabel: "Delete project" }))) return;
    saveTasks(tasks.filter((t) => t.projectId !== project.id));
    saveProjects(projects.filter((p) => p.id !== project.id));
    router.push("/projects");
  };

  const onDrop = (event, stageId, beforeId = null) => {
    event.preventDefault();
    event.stopPropagation();
    const id = event.dataTransfer.getData("text/plain") || dragId;
    const task = mine.find((t) => t.id === id);
    setDragId(null); setDropStage(null);
    if (task && !(task.stage === stageId && !beforeId)) moveTask(task, stageId, beforeId);
  };

  return <div className="tasks-page wm-page">
    {notice && <p className="workspace-notice workspace-toast" role="status">{notice}<button type="button" onClick={() => setNotice("")}>Dismiss</button></p>}
    <section className="tasks-heading panel wm-board-head">
      <div>
        <Link href="/projects" className="wm-back"><Icon name="back" size={14} />Projects</Link>
        <h1>{project.name}</h1>
        <p>{project.clientId ? <Link href={`/leads?open=${project.clientId}`}>{project.client || "Client"}</Link> : "Internal work"}{project.dueDate ? ` · Due ${fmtDate(project.dueDate)}` : ""}{project.owner ? ` · Lead: ${project.owner}` : ""}</p>
      </div>
      <div className="tasks-heading-actions">
        <div className="wm-progress wide" title={`${progress.percent}% done`}><i style={{ width: `${progress.percent}%` }} /></div>
        <span className="wm-progress-label">{progress.done}/{progress.total}</span>
        <label className="wm-select"><select value={project.status} onChange={(e) => setStatus(e.target.value)} aria-label="Project status" disabled={isViewer}>{PROJECT_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select><Icon name="chevron" size={12} /></label>
        {!isViewer && <button type="button" className="tasks-add-button" onClick={() => setTaskForm({ title: "", detail: "", priority: "Medium", due: "", owner: "You", stage: firstStage(project)?.id })}><Icon name="plus" size={16} />Add task</button>}
        {!isViewer && <div className="task-menu-wrap"><button type="button" aria-label="Project actions" aria-expanded={menu === "project"} onClick={() => setMenu(menu === "project" ? null : "project")}><Icon name="more" size={18} /></button>
          {menu === "project" && <div className="pipeline-popover"><button type="button" onClick={() => { setMenu(null); onEdit(); }}>Edit project</button><button type="button" onClick={() => { setMenu(null); setStagesOpen(true); }}>Change stages</button><button type="button" onClick={() => { setMenu(null); setStatus("archived"); }}>Archive project</button><button type="button" className="danger" onClick={deleteProject}>Delete project</button></div>}
        </div>}
      </div>
    </section>
    {project.description && <p className="wm-description">{project.description}</p>}

    <section className="wm-board" ref={boardRef} aria-label={`${project.name} board`}>
      {project.stages.map((stage) => {
        const column = mine.filter((t) => t.stage === stage.id).sort((a, b) => (a.position || 0) - (b.position || 0));
        return <div key={stage.id} className={`wm-column ${dropStage === stage.id ? "is-over" : ""} ${stage.done ? "is-done" : ""}`}
          onDragOver={(e) => { if (dragId) { e.preventDefault(); setDropStage(stage.id); } }} onDragLeave={() => setDropStage(null)} onDrop={(e) => onDrop(e, stage.id)}>
          <header><h2>{stage.name}{stage.done && <Icon name="check" size={13} />}</h2><span>{column.length}</span></header>
          <div className="wm-cards">
            {column.map((task) => {
              const late = taskIsOverdue(task, today);
              const movable = canMoveTask(task);
              return <article key={task.id} className={`wm-card ${task.completed ? "is-completed" : ""} ${dragId === task.id ? "is-dragging" : ""}`} draggable={movable}
                onDragStart={(e) => { e.dataTransfer.setData("text/plain", task.id); e.dataTransfer.effectAllowed = "move"; setDragId(task.id); }} onDragEnd={() => { setDragId(null); setDropStage(null); }}
                onDragOver={(e) => { if (dragId && dragId !== task.id) e.preventDefault(); }} onDrop={(e) => onDrop(e, stage.id, task.id)}>
                <button type="button" className="wm-card-open" onClick={() => setTaskForm({ id: task.id, title: task.title, detail: task.detail || "", priority: task.priority || "Medium", due: task.due || "", owner: task.owner || "You", stage: task.stage })}>
                  <b>{task.title}</b>
                  <span className="wm-card-meta">
                    <span className={`task-priority-badge ${String(task.priority || "medium").toLowerCase()}`}><i />{task.priority || "Medium"}</span>
                    {task.due && <span className={late ? "wm-late" : ""}><Icon name="calendar" size={11} />{late ? "Overdue · " : ""}{fmtDate(task.due)}</span>}
                    <span className="wm-avatar small" title={task.owner}>{initial(task.owner)}</span>
                  </span>
                </button>
                {movable && <div className="task-menu-wrap wm-card-menu"><button type="button" aria-label={`Move ${task.title}`} aria-expanded={menu === task.id} onClick={() => setMenu(menu === task.id ? null : task.id)}><Icon name="more" size={16} /></button>
                  {menu === task.id && <div className="pipeline-popover"><span>Move to</span>{project.stages.filter((s) => s.id !== task.stage).map((s) => <button key={s.id} type="button" onClick={() => { setMenu(null); moveTask(task, s.id); }}>{s.name}</button>)}<button type="button" className="danger" onClick={() => removeTask(task)}>Delete task</button></div>}
                </div>}
              </article>;
            })}
          </div>
          {!isViewer && (adding === stage.id
            ? <form className="wm-quick-add" onSubmit={(e) => addQuick(e, stage.id)}><input autoFocus value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Task title" aria-label={`New task in ${stage.name}`} onKeyDown={(e) => { if (e.key === "Escape") { setAdding(null); setNewTitle(""); } }} /><div><button type="submit">Add</button><button type="button" onClick={() => { setAdding(null); setNewTitle(""); }}>Cancel</button></div></form>
            : <button type="button" className="wm-add-card" onClick={() => { setAdding(stage.id); setNewTitle(""); }}><Icon name="plus" size={13} />Add a task</button>)}
        </div>;
      })}
    </section>
    <p className="form-hint wm-hint">Drag cards between stages, or use a card’s ⋯ menu. Moving a card to “{doneStage(project)?.name}” marks the task complete, and ticking it on the Tasks page moves it here.</p>

    {taskForm && <div className="pipeline-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setTaskForm(null); }}>
      <section className="pipeline-modal" role="dialog" aria-modal="true" aria-labelledby="board-task-title">
        <header><div><h2 id="board-task-title">{taskForm.id ? "Task" : "Add a task"}</h2><p>{project.name}</p></div><button type="button" aria-label="Close" onClick={() => setTaskForm(null)}><Icon name="close" size={18} /></button></header>
        <form onSubmit={submitTask}>
          <fieldset disabled={isViewer} className="wm-fieldset">
            <label>Task title<input required autoFocus value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} placeholder="What needs to be done?" /></label>
            <label>Details<input data-dictate value={taskForm.detail} onChange={(e) => setTaskForm({ ...taskForm, detail: e.target.value })} placeholder="A short note" /></label>
            <div className="pipeline-modal-fields">
              <label>Stage<select value={taskForm.stage} onChange={(e) => setTaskForm({ ...taskForm, stage: e.target.value })}>{project.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <label>Due date<input type="date" value={taskForm.due} onChange={(e) => setTaskForm({ ...taskForm, due: e.target.value })} /></label>
            </div>
            <div className="pipeline-modal-fields">
              <label>Priority<select value={taskForm.priority} onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}><option>Urgent</option><option>High</option><option>Medium</option><option>Low</option></select></label>
              <label>Assign to<select value={taskForm.owner} onChange={(e) => setTaskForm({ ...taskForm, owner: e.target.value })}>{[...new Set([taskForm.owner, ...owners])].map((o) => <option key={o} value={o}>{o}</option>)}</select></label>
            </div>
          </fieldset>
          <footer><button type="button" onClick={() => setTaskForm(null)}>{isViewer ? "Close" : "Cancel"}</button>{!isViewer && <button className="pipeline-add" type="submit"><Icon name={taskForm.id ? "check" : "plus"} size={15} />{taskForm.id ? "Save" : "Add task"}</button>}</footer>
        </form>
      </section>
    </div>}

    {stagesOpen && <StagesEditor project={project} tasks={mine} onClose={() => setStagesOpen(false)} onSave={async (stages) => {
      if (!(await may(project.owner, "this project"))) return;
      const ids = new Set(stages.map((s) => s.id));
      const next = { ...project, stages };
      saveProjects(projects.map((p) => (p.id === project.id ? next : p)));
      // tasks in a removed stage go to the first stage (the database does the same)
      if (mine.some((t) => !ids.has(t.stage) || (t.stage === done) !== Boolean(stages.find((s) => s.id === t.stage)?.done))) {
        saveTasks(tasks.map((t) => (t.projectId === project.id ? placeTask(t, next, ids.has(t.stage) ? t.stage : stages[0].id) : t)));
      }
      setStagesOpen(false);
    }} />}

    {form && <ProjectForm form={form} setForm={setForm} onSubmit={submitProject} owners={owners} clientOptions={clientOptions} />}
  </div>;
}

function StagesEditor({ project, tasks, onClose, onSave }) {
  const [stages, setStages] = useState(project.stages.map((s) => ({ ...s })));
  const [error, setError] = useState("");
  const update = (i, change) => setStages((list) => list.map((s, j) => (j === i ? { ...s, ...change } : s)));
  const move = (i, by) => setStages((list) => { const next = [...list]; const [s] = next.splice(i, 1); next.splice(Math.max(0, Math.min(next.length, i + by)), 0, s); return next; });
  const save = (e) => {
    e.preventDefault();
    const clean = stages.map((s) => ({ id: s.id, name: s.name.trim(), ...(s.done ? { done: true } : {}) }));
    if (clean.some((s) => !s.name)) return setError("Every stage needs a name.");
    if (clean.filter((s) => s.done).length !== 1) return setError("Choose one stage that means the task is done.");
    onSave(clean);
  };
  return <div className="pipeline-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="pipeline-modal wm-stages-modal" role="dialog" aria-modal="true" aria-labelledby="stages-title">
      <header><div><h2 id="stages-title">Change stages</h2><p>Rename, reorder, add or remove stages. Tick the one that means “done”.</p></div><button type="button" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button></header>
      <form onSubmit={save}>
        <ol className="wm-stage-list">{stages.map((s, i) => {
          const count = tasks.filter((t) => t.stage === s.id).length;
          return <li key={s.id}>
            <input value={s.name} maxLength={40} onChange={(e) => update(i, { name: e.target.value })} aria-label={`Stage ${i + 1} name`} />
            <label className="wm-done-pick" title="This stage means done"><input type="radio" name="done-stage" checked={Boolean(s.done)} onChange={() => setStages((list) => list.map((x, j) => ({ ...x, done: j === i })))} />Done</label>
            <button type="button" aria-label={`Move ${s.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button type="button" aria-label={`Move ${s.name} down`} disabled={i === stages.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button type="button" aria-label={`Remove ${s.name}`} disabled={stages.length <= 1} title={count ? `${count} task${count === 1 ? "" : "s"} will move to the first stage` : "Remove"} onClick={() => setStages((list) => list.filter((_, j) => j !== i))}><Icon name="trash" size={14} /></button>
          </li>;
        })}</ol>
        {stages.length < 12 && <button type="button" className="wm-add-card" onClick={() => setStages((list) => [...list.slice(0, -1).concat(list.at(-1)?.done ? [] : [list.at(-1)]).filter(Boolean), { id: newStageId(), name: "New stage" }, ...(list.at(-1)?.done ? [list.at(-1)] : [])])}><Icon name="plus" size={13} />Add a stage</button>}
        {error && <p className="auth-error" role="alert">{error}</p>}
        <footer><button type="button" onClick={onClose}>Cancel</button><button className="pipeline-add" type="submit"><Icon name="check" size={15} />Save stages</button></footer>
      </form>
    </section>
  </div>;
}
