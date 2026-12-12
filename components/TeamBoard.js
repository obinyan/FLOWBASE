"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "@/components/Icons";
import { readLeads } from "@/lib/leads";
import { localDateKey, readTasks } from "@/lib/tasks";
import { changeMemberStatus, createWorkspaceInvitation, deleteWorkspaceInvitation, getTeamData, removeWorkspaceMember, saveTeamRole, setMemberEditAccess } from "@/lib/backendSync";
import { confirmAction } from "@/components/ConfirmDialog";

const SEED = [];
const ROLES = ["Owner", "Admin", "Member", "Viewer"];

function initialsFor(name) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
}

export default function TeamBoard() {
  const [members, setMembers] = useState(SEED);
  const [storageReady, setStorageReady] = useState(false);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("All roles");
  const [status, setStatus] = useState("All status");
  const [quickFilter, setQuickFilter] = useState("All members");
  const [selected, setSelected] = useState([]);
  const [menuId, setMenuId] = useState(null);
  const [menuPosition, setMenuPosition] = useState(null);
  const [showMore, setShowMore] = useState(false);
  const [modal, setModal] = useState(null);
  const [draft, setDraft] = useState({ name: "", email: "", role: "Sales rep", status: "Active", leads: 0, tasks: 0 });

  useEffect(() => {
    const loadMembers = async () => {
      try { setMembers(await getTeamData()); }
      catch (error) { console.error("Could not load workspace team:", error); }
      finally { setStorageReady(true); }
    };
    window.addEventListener("flowbase:records-ready", loadMembers);
    window.addEventListener("flowbase:team-updated", loadMembers);
    loadMembers();
    return () => { window.removeEventListener("flowbase:records-ready", loadMembers); window.removeEventListener("flowbase:team-updated", loadMembers); };
  }, []);

  const activeCount = members.filter((member) => member.status === "Active").length;
  const invitationCount = members.filter((member) => member.status === "Invited").length;
  // Header counts use the same rules as the Leads and Tasks pages so the numbers match across pages.
  const [pageCounts, setPageCounts] = useState({ openLeads: 0, tasksThisWeek: 0, openLeadOwners: [] });
  useEffect(() => {
    const refresh = () => {
      const today = localDateKey();
      const end = new Date(); end.setDate(end.getDate() + 6);
      const weekEnd = localDateKey(end);
      setPageCounts({
        openLeads: readLeads().filter((lead) => !lead.archived && lead.recordType !== "client").length,
        openLeadOwners: readLeads().filter((lead) => !lead.archived && lead.recordType !== "client").map((lead) => String(lead.owner || "").trim()),
        tasksThisWeek: readTasks().filter((task) => !task.completed && task.due && task.due <= weekEnd && task.due >= today).length,
      });
    };
    refresh();
    const events = ["flowbase:leads-updated", "flowbase:tasks-updated", "flowbase:records-ready"];
    events.forEach((name) => window.addEventListener(name, refresh));
    return () => events.forEach((name) => window.removeEventListener(name, refresh));
  }, []);
  const visibleMembers = useMemo(() => members.filter((member) => {
    const search = query.trim().toLowerCase();
    return (!search || `${member.name} ${member.email} ${member.role}`.toLowerCase().includes(search))
      && (role === "All roles" || member.role === role)
      && (status === "All status" || member.status === status)
      && (quickFilter !== "Active members" || member.status === "Active")
      && (quickFilter !== "Admins" || ["Owner", "Admin"].includes(member.role))
      && (quickFilter !== "Invitations" || member.status === "Invited");
  }), [members, query, role, status, quickFilter]);
  const selectedAll = visibleMembers.length > 0 && visibleMembers.every((member) => selected.includes(member.id));
  const workload = members.filter((member) => member.leads > 0).sort((a, b) => b.leads - a.leads).slice(0, 5);
  // Lead coverage: how many open leads are owned by someone who is an active member right now
  // ("You", or a teammate whose account is active). Leads left with a removed or suspended
  // member, or with no owner, count as needing a new owner.
  // Lead owners are stored by first name (e.g. "Chinedu"), so match full and first names.
  const activeNames = new Set(["You", ...members.filter((member) => member.status === "Active" && !member.invitation).flatMap((member) => [member.name, String(member.name || "").split(/\s+/)[0]])]);
  const coveredLeads = pageCounts.openLeadOwners.filter((owner) => activeNames.has(owner)).length;
  const uncoveredLeads = pageCounts.openLeadOwners.length - coveredLeads;
  const capacity = pageCounts.openLeadOwners.length ? Math.round((coveredLeads / pageCounts.openLeadOwners.length) * 100) : 0;

  const resetFilters = () => { setQuery(""); setRole("All roles"); setStatus("All status"); setQuickFilter("All members"); };
  const updateMember = async (id, patch) => {
    const member = members.find((item) => item.id === id);
    if (!member || member.invitation) return;
    try {
      if (patch.role && patch.role !== member.role) await saveTeamRole(member.userId, patch.role);
      if (patch.status && patch.status !== member.status) await changeMemberStatus(member.userId, patch.status);
      if (typeof patch.canEdit === "boolean" && (patch.role || member.role) === "Member" && patch.canEdit !== Boolean(member.canEdit)) await setMemberEditAccess(member.userId, patch.canEdit);
      window.dispatchEvent(new Event("flowbase:team-updated"));
    } catch (error) { console.error("Could not update team member:", error); }
  };
  const openInvite = () => { setDraft({ name: "", email: "", role: "Member", status: "Active", leads: 0, tasks: 0 }); setModal({ type: "invite" }); };
  const openEdit = (member) => { setDraft({ name: member.name, email: member.email, role: member.role, status: member.status, leads: member.leads, tasks: member.tasks, canEdit: Boolean(member.canEdit) }); setModal({ type: "edit", id: member.id }); };
  const saveMember = async (event) => {
    event.preventDefault();
    if (!draft.email.trim()) return;
    try {
      if (modal.type === "invite") await createWorkspaceInvitation(draft.email.trim(), draft.role);
      else if (modal.type === "edit") {
        const member = members.find((item) => item.id === modal.id);
        if (member?.invitation) {
          await deleteWorkspaceInvitation(member.id);
          await createWorkspaceInvitation(draft.email.trim(), draft.role);
        } else {
          const ok = await confirmAction({ title: `Save changes for ${member?.name || "this member"}?`, message: "Their role and access will change straight away.", confirmLabel: "Save changes", tone: "neutral" });
          if (!ok) return;
          await updateMember(modal.id, { role: draft.role, status: draft.status, canEdit: Boolean(draft.canEdit) });
        }
      }
      setModal(null);
      window.dispatchEvent(new Event("flowbase:team-updated"));
    } catch (error) { window.alert(error.message || "The team change could not be saved."); }
  };
  const removeMember = async (id) => {
    const member = members.find((item) => item.id === id);
    const ok = await confirmAction(member?.invitation
      ? { title: "Revoke this invitation?", message: `${member.email} will no longer be able to join with this invitation.`, confirmLabel: "Revoke invitation" }
      : { title: `Remove ${member?.name || "this member"}?`, message: "They will lose access to this workspace straight away. Their leads and tasks stay in the workspace.", confirmLabel: "Remove member" });
    if (!ok) { setMenuId(null); return; }
    try {
      if (member?.invitation) await deleteWorkspaceInvitation(id);
      else if (member?.userId && !member.isCurrent) await removeWorkspaceMember(member.userId);
      setSelected((current) => current.filter((value) => value !== id));
      setMenuId(null);
      window.dispatchEvent(new Event("flowbase:team-updated"));
    } catch (error) { window.alert(error.message || "This member could not be removed."); }
  };
  const bulkSetRole = async (nextRole) => { await Promise.all(members.filter((member) => selected.includes(member.id) && !member.invitation).map((member) => saveTeamRole(member.userId, nextRole))); setSelected([]); window.dispatchEvent(new Event("flowbase:team-updated")); };

  return <div className="team-page">
    <section className="team-heading panel"><div><h1>Team</h1><p>Bring your people together and see work at a glance.</p></div><div className="team-heading-actions"><label className="team-top-search"><Icon name="search" size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" aria-label="Search team" />{query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><Icon name="close" size={14} /></button>}</label><button type="button" className="team-invite-button" onClick={openInvite}><Icon name="plus" size={16} />Invite member</button></div></section>

    <section className="team-overview"><div className="team-overview-title"><h2 className="section-kicker">Workspace People</h2></div><div className="team-stats">
      <button className="team-stat" style={{ "--team-stat-color": "#9477ff" }} onClick={resetFilters}><span>TEAM MEMBERS</span><strong>{members.filter((member) => !member.invitation).length}</strong></button>
      <a className="team-stat" href="/leads" style={{ "--team-stat-color": "#58c8f0" }}><span>OPEN LEADS</span><strong>{pageCounts.openLeads}</strong></a>
      <a className="team-stat" href="/tasks" style={{ "--team-stat-color": "#f4bb4d" }}><span>TASKS THIS WEEK</span><strong>{pageCounts.tasksThisWeek}</strong></a>
      <button className="team-stat" style={{ "--team-stat-color": "#f28d77" }} onClick={() => setQuickFilter(quickFilter === "Invitations" ? "All members" : "Invitations")}><span>PENDING INVITES</span><strong>{invitationCount}</strong></button>
    </div></section>

    <div className="team-content-grid"><section className="team-list-panel">
      <div className="team-toolbar"><label className="team-list-search"><Icon name="search" size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name or email" aria-label="Search team members" />{query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><Icon name="close" size={13} /></button>}</label>
        <label className="team-select"><select value={role} onChange={(event) => setRole(event.target.value)} aria-label="Filter by role"><option>All roles</option>{ROLES.map((item) => <option key={item}>{item}</option>)}</select><Icon name="chevron" size={13} /></label>
        <label className="team-select"><select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by status"><option>All status</option><option>Active</option><option>Suspended</option><option>Invited</option></select><Icon name="chevron" size={13} /></label>
        <label className="team-selectall"><input type="checkbox" checked={selectedAll} onChange={() => setSelected((current) => selectedAll ? current.filter((id) => !visibleMembers.some((member) => member.id === id)) : [...new Set([...current, ...visibleMembers.map((member) => member.id)])])} />Select all</label>
        <div className="team-more-wrap"><button type="button" aria-label="Team options" aria-expanded={showMore} onClick={() => setShowMore((value) => !value)}><Icon name="more" size={19} /></button>{showMore && <div className="pipeline-popover"><button type="button" onClick={() => { setQuickFilter("Active members"); setShowMore(false); }}>Show active members</button><button type="button" onClick={() => { resetFilters(); setShowMore(false); }}>Reset filters</button><button type="button" onClick={() => { openInvite(); setShowMore(false); }}>Invite member</button></div>}</div>
      </div>
      <div className="team-board-filters"><span>TEAM FILTERS</span>{["Active members", "Admins", "Invitations"].map((filter) => <button type="button" key={filter} className={quickFilter === filter ? "active" : ""} onClick={() => setQuickFilter(quickFilter === filter ? "All members" : filter)}><i />{filter}</button>)}{quickFilter !== "All members" && <button type="button" className="team-clear-filter" onClick={() => setQuickFilter("All members")}>Clear</button>}</div>
      {selected.length > 0 && <div className="team-bulkbar"><span>{selected.length} selected</span><label>Set role<select key={selected.length} defaultValue="" onChange={(event) => event.target.value && bulkSetRole(event.target.value)}><option value="" disabled>Choose role</option>{ROLES.map((item) => <option key={item}>{item}</option>)}</select></label><button type="button" onClick={() => setSelected([])}>Clear selection</button></div>}
      <div className="team-table-scroll"><table className="team-table"><thead><tr><th className="team-check-cell" /><th>MEMBER</th><th>ROLE</th><th>LEADS</th><th>TASKS</th><th>STATUS</th><th aria-label="Actions" /></tr></thead><tbody>{visibleMembers.map((member) => <tr key={member.id} className={selected.includes(member.id) ? "selected" : ""}><td className="team-check-cell"><input type="checkbox" checked={selected.includes(member.id)} onChange={() => setSelected((current) => current.includes(member.id) ? current.filter((id) => id !== member.id) : [...current, member.id])} aria-label={`Select ${member.name}`} /></td><td><button type="button" className="team-person-cell" onClick={() => openEdit(member)}><i className="team-avatar">{member.initials || (member.invitation ? <Icon name="mail" size={14} /> : "")}</i><span><b>{member.name || member.email}</b><small>{member.invitation ? "Invitation pending" : member.email}</small></span></button></td><td><label className="team-role-pill"><select value={member.role} disabled={member.invitation || member.isCurrent} onChange={(event) => updateMember(member.id, { role: event.target.value })} aria-label={`Role for ${member.name}`}>{ROLES.map((item) => <option key={item}>{item}</option>)}</select><Icon name="chevron" size={11} /></label></td><td>{member.leads}</td><td>{member.tasks}</td><td><label className={`team-status-pill ${member.status.toLowerCase()}`}><i /><select value={member.status} disabled={member.invitation || member.isCurrent} onChange={(event) => updateMember(member.id, { status: event.target.value })} aria-label={`Status for ${member.name}`}><option>Active</option><option>Suspended</option><option>Invited</option></select><Icon name="chevron" size={11} /></label></td><td className="team-row-action"><div className="team-more-wrap"><button type="button" aria-label={`Actions for ${member.name}`} aria-expanded={menuId === member.id} onClick={(event) => { if (menuId === member.id) { setMenuId(null); setMenuPosition(null); } else { const rect = event.currentTarget.getBoundingClientRect(); const width = 190; const height = 150; setMenuPosition({ top: Math.max(8, Math.min(window.innerHeight - height - 8, rect.bottom + 4)), left: Math.max(8, Math.min(window.innerWidth - width - 8, rect.right - width)) }); setMenuId(member.id); } }}><Icon name="more" size={18} /></button>{menuId === member.id && menuPosition && createPortal(<div className="pipeline-popover" style={{ position: "fixed", top: menuPosition.top, left: menuPosition.left, right: "auto", zIndex: 10000, minWidth: 190 }}><button type="button" onClick={() => { openEdit(member); setMenuId(null); setMenuPosition(null); }}>Edit member</button><button type="button" onClick={() => { if (member.invitation) openEdit(member); else updateMember(member.id, { status: member.status === "Active" ? "Suspended" : "Active" }); setMenuId(null); setMenuPosition(null); }}>{member.status === "Invited" ? "Edit invitation" : member.status === "Active" ? "Suspend access" : "Restore access"}</button><button type="button" disabled={member.isCurrent} onClick={() => removeMember(member.id)}>{member.invitation ? "Revoke invitation" : "Remove member"}</button></div>, document.body)}</div></td></tr>)}</tbody></table>{visibleMembers.length === 0 && <div className="team-empty"><Icon name="leads" size={24} /><p>No team members match these filters.</p><button type="button" onClick={resetFilters}>Clear filters</button></div>}</div>
      <button type="button" className="team-invite-strip" onClick={openInvite}><Icon name="plus" size={13} />Invite a teammate</button>
    </section>

    <aside className="team-activity-panel"><header><h2>Team activity</h2><p>Lead ownership and task load</p></header><section className="team-capacity-card"><span>LEAD COVERAGE</span><b>{pageCounts.openLeadOwners.length ? `${capacity}% covered` : "No open leads"}</b><small>{pageCounts.openLeadOwners.length ? `${coveredLeads} of ${pageCounts.openLeadOwners.length} open leads have an active owner${uncoveredLeads ? ` · ${uncoveredLeads} ${uncoveredLeads === 1 ? "needs" : "need"} a new owner` : ""}` : "Add leads to see how they are shared across the team."}</small><i><span style={{ width: `${capacity}%` }} /></i></section>
      <section className="team-ownership"><span>LEAD OWNERSHIP</span>{workload.map((member, index) => <div className="team-owner-bar" key={member.id}><p><span>{member.name.split(" ")[0]}</span><b>{member.leads}</b></p><i><span className={`owner-fill fill-${index}`} style={{ width: `${Math.max(8, member.leads / Math.max(...workload.map((person) => person.leads)) * 100)}%` }} /></i></div>)}</section>
      <section className="team-recent"><span>RECENT ACTIVITY</span><p className="team-recent-empty">No recent team activity yet. Updates will appear here as your team gets started.</p></section>
      <button type="button" className="team-activity-link" onClick={() => setModal({ type: "activity" })}>View team activity <Icon name="arrow" size={13} /></button>
    </aside></div>

    {modal && <div className="pipeline-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null); }}><section className="pipeline-modal team-modal" role="dialog" aria-modal="true" aria-labelledby="team-modal-title"><header><div><h2 id="team-modal-title">{modal.type === "invite" ? "Invite a teammate" : modal.type === "activity" ? "Team activity" : "Edit team member"}</h2><p>{modal.type === "invite" ? "Send an invitation to your workspace." : modal.type === "activity" ? "Recent changes across your workspace." : "Update access and team details."}</p></div><button type="button" aria-label="Close" onClick={() => setModal(null)}><Icon name="close" size={18} /></button></header>{modal.type === "activity" ? <div className="team-activity-modal-list"><p>No team activity yet. Updates will appear here as your team gets started.</p></div> : <form onSubmit={saveMember}><label>Full name<input autoFocus disabled={modal.type === "edit"} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Member name" /></label><label>Email address<input required type="email" disabled={modal.type === "edit" && !members.find((item) => item.id === modal.id)?.invitation} value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} placeholder="name@company.com" /></label><div className="pipeline-modal-fields"><label>Role<select value={ROLES.includes(draft.role) ? draft.role : "Member"} onChange={(event) => setDraft({ ...draft, role: event.target.value })}>{ROLES.map((item) => <option key={item}>{item}</option>)}</select></label>{modal.type === "edit" && <label>Status<select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}><option>Active</option><option>Suspended</option></select></label>}</div>{modal.type === "edit" && !members.find((item) => item.id === modal.id)?.invitation && <div className="team-edit-access">{draft.role === "Member" ? <label className="team-edit-toggle"><input type="checkbox" checked={Boolean(draft.canEdit)} onChange={(event) => setDraft({ ...draft, canEdit: event.target.checked })} /><span><b>Can edit and delete records</b><small>Off: they can add leads, notes, tasks and payments, but must ask an admin before changing or deleting anything.</small></span></label> : <p>{["Owner", "Admin"].includes(draft.role) ? "Owners and admins can edit and delete everything in this workspace." : "Viewers can only look. They cannot add, edit or delete anything."}</p>}</div>}<footer><button type="button" onClick={() => setModal(null)}>Cancel</button><button className="pipeline-add" type="submit">{modal.type === "invite" ? "Send invitation" : "Save changes"}</button></footer></form>}</section></div>}
  </div>;
}
