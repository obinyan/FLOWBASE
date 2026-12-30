"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Icon from "./Icons";
import Logo from "./Logo";
import { signOutAndClear } from "@/lib/session";
import { InstallButton } from "@/components/InstallApp";
import { NAV } from "@/lib/data";
import { ACCOUNTS_URL, QUICK_FILTERS } from "@/lib/config";
import { IdCardIcon } from "@/components/IdCardIcon";
import PlugAI from "@/components/PlugAI";

export default function Sidebar({ open, onClose, searchQuery, onSearchChange }) {
  const pathname = usePathname();
  const router = useRouter();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(() => ["/tasks", "/calendar", "/projects", "/automations"].some((p) => pathname.startsWith(p)));
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [workspaceSection, setWorkspaceSection] = useState("");
  const isActive = (href) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
  const workspaceActive = pathname.startsWith("/workspace") && (!workspaceSection || ["leads", "clients", "businesses", "payments"].includes(workspaceSection));
  const pipelineActive = pathname.startsWith("/workspace") && workspaceSection === "pipeline";
  const showWorkspaceOverview = () => {
    setWorkspaceSection("");
    setWorkspaceOpen(true);
    onClose();
    window.dispatchEvent(new CustomEvent("flowbase:workspace-section-changed", { detail: "" }));
    router.push("/workspace");
  };
  useEffect(() => {
    const syncWorkspaceSection = () => {
      const section = pathname.startsWith("/workspace") ? new URLSearchParams(window.location.search).get("tab") || "" : "";
      setWorkspaceSection(section);
      if (pathname.startsWith("/workspace")) setWorkspaceOpen(section !== "pipeline");
    };
    const onWorkspaceSectionChange = (event) => {
      const section = event.detail || "";
      setWorkspaceSection(section);
      setWorkspaceOpen(section !== "pipeline");
    };
    syncWorkspaceSection();
    window.addEventListener("popstate", syncWorkspaceSection);
    window.addEventListener("flowbase:workspace-section-changed", onWorkspaceSectionChange);
    return () => {
      window.removeEventListener("popstate", syncWorkspaceSection);
      window.removeEventListener("flowbase:workspace-section-changed", onWorkspaceSectionChange);
    };
  }, [pathname]);

  return (
    <>
      <div className={`scrim ${open ? "show" : ""}`} onClick={onClose} aria-hidden="true" />
      <aside className={`sidebar ${open ? "open" : ""}`} aria-label="Primary">
        {/* Pinned at the top: the Flowbase name and search. The menu below scrolls. */}
        <div className="sidebar-head">
        <div className="sidebar-logo"><Logo /></div>

        <label className="search">
          <Icon name="search" size={18} />
          <input type="search" placeholder="Search anything in Flowbase" value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)} aria-label="Search anything in Flowbase" />
        </label>

        </div>

        <div className="sidebar-scroll">
        <nav className="nav primary">
          {NAV.filter((item) => !["Workspace", "Tasks", "Reports"].includes(item.label)).map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={onClose}
              className={`nav-item ${isActive(item.href) ? "active" : ""}`}
              aria-current={isActive(item.href) ? "page" : undefined}
            >
              <Icon name={item.icon} size={28} />
              <span>{item.label}</span>
            </Link>
          ))}

          <div className={`nav-group ${pathname.startsWith("/workspace") ? "active-group" : ""}`}>
            <div className="nav-group-row workspace-row">
              <button
                type="button"
                className={`nav-item workspace-nav-toggle ${workspaceActive ? "active" : ""}`}
                onClick={showWorkspaceOverview}
              >
                <Icon name="dashboard" size={28} />
                <span>Workspace</span>
              </button>
              <button type="button" className="nav-group-toggle workspace-chevron-toggle" aria-label={workspaceOpen ? "Hide workspace sections" : "Show workspace sections"} aria-expanded={workspaceOpen} aria-controls="workspace-submenu" onClick={() => setWorkspaceOpen((value) => !value)}>
                <Icon name="chevron" size={15} className={workspaceOpen ? "up" : ""} />
              </button>
            </div>
            {workspaceOpen ? (
              <div className="nav-submenu" id="workspace-submenu">
                <Link href="/workspace?tab=leads" onClick={() => { setWorkspaceSection("leads"); setWorkspaceOpen(true); onClose(); window.dispatchEvent(new CustomEvent("flowbase:workspace-section-changed", { detail: "leads" })); }} className={`nav-subitem ${pathname.startsWith("/workspace") && workspaceSection === "leads" ? "active" : ""}`}>
                  <Icon name="leads" size={17} /><span>Leads</span>
                </Link>
                <Link href="/workspace?tab=clients" onClick={() => { setWorkspaceSection("clients"); setWorkspaceOpen(true); onClose(); window.dispatchEvent(new CustomEvent("flowbase:workspace-section-changed", { detail: "clients" })); }} className={`nav-subitem ${pathname.startsWith("/workspace") && workspaceSection === "clients" ? "active" : ""}`}>
                  <Icon name="briefcase" size={17} /><span>Clients</span>
                </Link>
                <Link href="/workspace?tab=businesses" onClick={() => { setWorkspaceSection("businesses"); setWorkspaceOpen(true); onClose(); window.dispatchEvent(new CustomEvent("flowbase:workspace-section-changed", { detail: "businesses" })); }} className={`nav-subitem ${pathname.startsWith("/workspace") && workspaceSection === "businesses" ? "active" : ""}`}>
                  <Icon name="building" size={17} /><span>Businesses</span>
                </Link>
                <Link href="/workspace?tab=payments" onClick={() => { setWorkspaceSection("payments"); setWorkspaceOpen(true); onClose(); window.dispatchEvent(new CustomEvent("flowbase:workspace-section-changed", { detail: "payments" })); }} className={`nav-subitem ${pathname.startsWith("/workspace") && workspaceSection === "payments" ? "active" : ""}`}>
                  <Icon name="report" size={17} /><span>Payments</span>
                </Link>
              </div>
            ) : null}
          </div>

          <Link
            href="/workspace?tab=pipeline"
            onClick={() => { setWorkspaceSection("pipeline"); setWorkspaceOpen(false); onClose(); window.dispatchEvent(new CustomEvent("flowbase:workspace-section-changed", { detail: "pipeline" })); }}
            className={`nav-item ${pipelineActive ? "active" : ""}`}
            aria-current={pipelineActive ? "page" : undefined}
          >
            <Icon name="pipeline" size={28} />
            <span>Pipeline</span>
          </Link>

          <Link href="/campaigns" onClick={onClose} className={`nav-item ${pathname.startsWith("/campaigns") ? "active" : ""}`} aria-current={pathname.startsWith("/campaigns") ? "page" : undefined}>
            <Icon name="mail" size={28} /><span>Campaigns</span>
          </Link>

          <Link href="/support" onClick={onClose} className={`nav-item ${pathname.startsWith("/support") ? "active" : ""}`} aria-current={pathname.startsWith("/support") ? "page" : undefined}>
            <Icon name="help" size={28} /><span>Support</span>
          </Link>

          <div className={`nav-group ${["/tasks", "/calendar", "/projects", "/automations"].some((p) => pathname.startsWith(p)) ? "active-group" : ""}`}>
            <div className="nav-group-row">
              <Link href="/tasks" onClick={onClose} className={`nav-item ${pathname.startsWith("/tasks") ? "active" : ""}`} aria-current={pathname.startsWith("/tasks") ? "page" : undefined}>
                <Icon name="tasks" size={28} /><span>Tasks</span>
              </Link>
              <button type="button" className="nav-group-toggle" aria-label={tasksOpen ? "Hide task views" : "Show task views"} aria-expanded={tasksOpen} onClick={() => setTasksOpen((value) => !value)}>
                <Icon name="chevron" size={15} className={tasksOpen ? "up" : ""} />
              </button>
            </div>
            {tasksOpen ? (
              <div className="nav-submenu">
                <Link href="/projects" onClick={onClose} className={`nav-subitem ${pathname.startsWith("/projects") ? "active" : ""}`}>
                  <Icon name="dashboard" size={17} /><span>Projects</span>
                </Link>
                <Link href="/calendar" onClick={onClose} className={`nav-subitem ${pathname.startsWith("/calendar") ? "active" : ""}`}>
                  <Icon name="calendar" size={17} /><span>Calendar</span>
                </Link>
                <Link href="/automations" onClick={onClose} className={`nav-subitem ${pathname.startsWith("/automations") ? "active" : ""}`}>
                  <Icon name="clock" size={17} /><span>Automations</span>
                </Link>
              </div>
            ) : null}
          </div>

          {NAV.filter((item) => item.label === "Reports").map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={onClose}
              className={`nav-item ${isActive(item.href) ? "active" : ""}`}
              aria-current={isActive(item.href) ? "page" : undefined}
            >
              <Icon name={item.icon} size={28} />
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>

        <hr className="divider" />

        <button type="button" className="quick-toggle" aria-expanded={filtersOpen}
          aria-controls="quick-filters" onClick={() => setFiltersOpen((v) => !v)}>
          <span>Quick filters</span>
          <Icon name="chevron" size={18} className={`chev ${filtersOpen ? "up" : ""}`} />
        </button>
        <div id="quick-filters" className={`quick-list ${filtersOpen ? "open" : ""}`}>
          <div className="quick-inner">
            {QUICK_FILTERS.map((f) => (
              <Link key={f.label} href={f.href} className="quick-item" onClick={onClose}
                tabIndex={filtersOpen ? 0 : -1}>{f.label}</Link>
            ))}
          </div>
        </div>

        <nav className="nav secondary">
          <Link href="/team" onClick={onClose} className={`nav-item small ${isActive("/team") ? "active" : ""}`}>
            <Icon name="leads" size={26} /><span>Team</span>
          </Link>
          <Link href="/settings" onClick={onClose} className={`nav-item small ${isActive("/settings") ? "active" : ""}`}>
            <Icon name="settings" size={26} /><span>Settings</span>
          </Link>
          <a href={`${ACCOUNTS_URL}/account`} target="_blank" rel="noopener noreferrer" onClick={onClose} className="nav-item small">
            <IdCardIcon size={26} /><span>PlugNet ID</span>
          </a>
          <InstallButton variant="sidebar" onDone={onClose} />
          <button type="button" className="nav-item small nav-logout" onClick={signOutAndClear}>
            <Icon name="lock" size={26} /><span>Log out</span>
          </button>
        </nav>
        </div>

        {/* Pinned to the bottom of the sidebar so Plug AI is always in view; the menu above scrolls. */}
        <div className="sidebar-foot">
          <PlugAI />
        </div>
      </aside>
    </>
  );
}
