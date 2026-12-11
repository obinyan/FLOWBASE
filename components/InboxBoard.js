"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Icon from "@/components/Icons";
import { INBOX_KEY, readInbox } from "@/lib/inbox";
import { uploadMessageAttachment } from "@/lib/backendSync";
import { localDateKey, readTasks, TASKS_EVENT } from "@/lib/tasks";

const KEY = INBOX_KEY;

export default function InboxBoard() {
  const [view, setView] = useState("messages");
  const [messages, setMessages] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [messageSearch, setMessageSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [notificationFilter, setNotificationFilter] = useState("All");
  const [reply, setReply] = useState("");
  const [modal, setModal] = useState(false);
  const [compose, setCompose] = useState({ to: "", text: "" });
  const [history, setHistory] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const loadedSnapshot = useRef("");
  const [attachment, setAttachment] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false); // phones: show one conversation at a time
  const [tasks, setTasks] = useState([]);
  const [calendarFollowUps, setCalendarFollowUps] = useState(0);
  useEffect(() => { if (mobileOpen) document.querySelector(".inbox-workspace")?.scrollIntoView({ block: "start" }); }, [mobileOpen, selectedId]);
  useEffect(() => {
    const refresh = () => {
      setTasks(readTasks());
      try {
        const today = localDateKey();
        const saved = JSON.parse(localStorage.getItem("flowbase:calendar:v2") || "[]");
        setCalendarFollowUps(Array.isArray(saved) ? saved.filter((item) => item && !item.taskId && item.kind === "Follow-up" && item.date === today).length : 0);
      } catch { setCalendarFollowUps(0); }
    };
    refresh();
    window.addEventListener(TASKS_EVENT, refresh);
    window.addEventListener("flowbase:calendar-updated", refresh);
    window.addEventListener("flowbase:records-ready", refresh);
    return () => {
      window.removeEventListener(TASKS_EVENT, refresh);
      window.removeEventListener("flowbase:calendar-updated", refresh);
      window.removeEventListener("flowbase:records-ready", refresh);
    };
  }, []);

  useEffect(() => {
    setView(new URLSearchParams(window.location.search).get("view") === "notifications" ? "notifications" : "messages");
    const saved = readInbox();
    loadedSnapshot.current = JSON.stringify({ messages: saved.messages, notifications: saved.notifications });
    setMessages(saved.messages);
    setNotifications(saved.notifications);
    const messagesFromStorage = saved.messages;
    setSelectedId(messagesFromStorage[0]?.id ?? null);
    setHydrated(true);
  }, []);
  useEffect(() => {
    const refresh = () => {
      const saved = readInbox();
      loadedSnapshot.current = JSON.stringify({ messages: saved.messages, notifications: saved.notifications });
      setMessages(saved.messages);
      setNotifications(saved.notifications);
      setSelectedId((current) => saved.messages.some((item) => item.id === current) ? current : saved.messages[0]?.id ?? null);
    };
    window.addEventListener("flowbase:records-ready", refresh);
    return () => window.removeEventListener("flowbase:records-ready", refresh);
  }, []);
  // Save only real changes made on this page; never write back the copy that was loaded,
  // or newer data that arrived from the server meanwhile would be overwritten.
  useEffect(() => { if (hydrated) { const snapshot = JSON.stringify({ messages, notifications }); if (snapshot === loadedSnapshot.current) return; loadedSnapshot.current = snapshot; try { localStorage.setItem(KEY, snapshot); } catch {} window.dispatchEvent(new Event("flowbase:inbox-updated")); } }, [messages, notifications, hydrated]);

  const selected = messages.find((item) => item.id === selectedId) || messages[0];
  const unreadMessages = messages.filter((item) => item.unread).length;
  const todayKey = localDateKey();
  const followUpsToday = tasks.filter((task) => !task.completed && task.due === todayKey).length + calendarFollowUps;
  // Next open task for the lead in the open conversation (shown as the follow-up reminder).
  const nextTask = selected ? tasks
    .filter((task) => !task.completed && ((selected.leadId && task.clientId === selected.leadId) || (selected.lead && task.lead === selected.lead)))
    .sort((a, b) => `${a.due} ${a.time}`.localeCompare(`${b.due} ${b.time}`))[0] : null;
  const nextTaskWhen = nextTask ? `${nextTask.due === todayKey ? "Today" : new Date(`${nextTask.due}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}${nextTask.time ? `, ${nextTask.time}` : ""}` : "";
  const unreadNotifications = notifications.filter((item) => item.unread).length;
  const visibleMessages = useMemo(() => messages.filter((item) => {
    const match = `${item.name} ${item.detail} ${item.preview}`.toLowerCase().includes(messageSearch.toLowerCase());
    return match && (filter === "All" || (filter === "Unread" ? item.unread : item.archived));
  }), [messages, messageSearch, filter]);
  const visibleNotifications = notifications.filter((item) => notificationFilter === "All" || item.unread);

  const selectMessage = (item) => {
    setSelectedId(item.id);
    setMessages((current) => current.map((message) => message.id === item.id ? { ...message, unread: false } : message));
  };
  const sendReply = async (event) => {
    event.preventDefault();
    if ((!reply.trim() && !attachment) || !selected) return;
    const file = attachment;
    const nextMessage = { id: crypto.randomUUID(), side: "me", text: reply.trim(), sentAt: new Date().toISOString(), time: new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) };
    setMessages((current) => current.map((item) => item.id === selected.id ? { ...item, preview: nextMessage.text, time: nextMessage.time, messages: [...item.messages, nextMessage] } : item));
    setReply("");
    setAttachment(null);
    if (file) {
      try {
        const url = await uploadMessageAttachment(selected.id, nextMessage.id, file);
        setMessages((current) => current.map((item) => item.id === selected.id ? { ...item, messages: item.messages.map((message) => message.id === nextMessage.id ? { ...message, attachments: [{ name: file.name, url }] } : message) } : item));
      } catch (error) { window.alert(error.message || "The attachment could not be saved."); }
    }
  };
  const sendCompose = (event) => {
    event.preventDefault();
    if (!compose.to.trim() || !compose.text.trim()) return;
    const matched = messages.find((item) => item.name.toLowerCase() === compose.to.trim().toLowerCase());
    if (matched) {
      setSelectedId(matched.id);
      const nextMessage = { id: crypto.randomUUID(), side: "me", text: compose.text.trim(), sentAt: new Date().toISOString(), time: "Now" };
      setMessages((current) => current.map((item) => item.id === matched.id ? { ...item, preview: nextMessage.text, time: "Now", messages: [...item.messages, nextMessage] } : item));
    } else {
      const newMessage = { id: crypto.randomUUID(), name: compose.to.trim(), detail: "New conversation", initials: compose.to.trim().split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase(), preview: compose.text.trim(), time: "Now", unread: false, lead: "Linked lead", messages: [{ id: crypto.randomUUID(), side: "me", text: compose.text.trim(), sentAt: new Date().toISOString(), time: "Now" }] };
      setMessages((current) => [newMessage, ...current]);
      setSelectedId(newMessage.id);
    }
    setView("messages"); setFilter("All"); setModal(false); setCompose({ to: "", text: "" });
  };
  const archiveSelected = () => {
    if (!selected) return;
    setMessages((current) => current.map((item) => item.id === selected.id ? { ...item, archived: !item.archived } : item));
  };
  const markAllRead = () => setNotifications((current) => current.map((item) => ({ ...item, unread: false })));

  return <div className="inbox-page">
    <section className="inbox-heading panel"><div><h1>Inbox</h1><p>Messages and updates that keep your leads moving.</p></div><button type="button" className="inbox-compose-button" onClick={() => setModal(true)}><Icon name="plus" size={15} />Compose</button></section>
    <section className="inbox-overview"><div><span className="inbox-eyebrow">COMMUNICATIONS</span><h2>Stay on top of every conversation</h2><p>Read lead messages and catch important updates in one place.</p></div><div className="inbox-stats"><button type="button" onClick={() => { setView("messages"); setFilter("Unread"); }}><i className="violet"/><span>UNREAD MESSAGES</span><b>{unreadMessages}</b><small>Needs a reply</small></button><button type="button" onClick={() => { setView("notifications"); setNotificationFilter("Unread"); }}><i className="blue"/><span>NEW NOTIFICATIONS</span><b>{unreadNotifications}</b><small>Since your last visit</small></button><Link href="/calendar"><i className="yellow"/><span>FOLLOW-UPS TODAY</span><b>{followUpsToday}</b><small>{followUpsToday ? "Due today" : "Nothing scheduled"}</small></Link></div></section>
    <section className="inbox-workspace panel">
      <div className="inbox-tabs"><button type="button" className={view === "messages" ? "active" : ""} onClick={() => { setView("messages"); setMobileOpen(false); }}><Icon name="mail" size={15}/>Messages<span>{unreadMessages}</span></button><button type="button" className={view === "notifications" ? "active" : ""} onClick={() => { setView("notifications"); setMobileOpen(false); }}><Icon name="bell" size={15}/>Notifications<span>{unreadNotifications}</span></button></div>
      <div className={`inbox-columns ${view === "notifications" ? "notifications-focus" : ""} ${mobileOpen ? "mobile-open" : ""}`}>
        <section className="inbox-thread-list" aria-label="Message conversations"><label className="inbox-search"><Icon name="search" size={15}/><input value={messageSearch} onChange={(event) => setMessageSearch(event.target.value)} placeholder="Search messages" aria-label="Search messages"/>{messageSearch && <button type="button" onClick={() => setMessageSearch("")} aria-label="Clear search"><Icon name="close" size={14}/></button>}</label><div className="inbox-filter-tabs">{["All", "Unread", "Archived"].map((item) => <button type="button" key={item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)}>{item}</button>)}</div><div className="inbox-thread-items">{visibleMessages.map((item) => <button type="button" className={`inbox-thread ${selected?.id === item.id && view === "messages" ? "selected" : ""}`} key={item.id} onClick={() => { selectMessage(item); setView("messages"); setMobileOpen(true); }}><i className="inbox-avatar">{item.initials}</i><span className="inbox-thread-copy"><b>{item.name}</b><small>{item.detail}</small><span>{item.preview}</span></span><time>{item.time}</time>{item.unread && <i className="inbox-unread-dot"/>}</button>)}{visibleMessages.length === 0 && <p className="inbox-empty">No conversations found. Compose a message to start a conversation.</p>}</div></section>
        <section className="inbox-conversation" aria-label="Selected conversation">{selected ? <><header className="inbox-conversation-head"><button type="button" className="inbox-back" aria-label="Back to conversations" onClick={() => setMobileOpen(false)}><Icon name="back" size={18}/></button><i className="inbox-avatar">{selected.initials}</i><span><b>{selected.name}</b><small>{selected.detail}</small></span><button type="button" aria-label={selected.archived ? "Unarchive conversation" : "Archive conversation"} title={selected.archived ? "Unarchive" : "Archive"} onClick={archiveSelected}><Icon name="more" size={20}/></button></header><Link className="inbox-linked-lead" href="/leads"><small>LINKED LEAD</small><b>{[selected.name, selected.lead].filter(Boolean).join(" · ")}</b><span>Open lead <Icon name="arrow" size={13}/></span></Link><div className="inbox-day-divider"><i/>TODAY<i/></div><div className="inbox-bubbles">{selected.messages.map((item, index) => <div className={`inbox-bubble ${item.side === "me" ? "mine" : ""}`} key={`${item.id || item.time}-${index}`}><p>{item.text}</p>{(item.attachments || []).map((file) => file.url ? <a key={file.id || file.name} href={file.url} target="_blank" rel="noreferrer">{file.name}</a> : <small key={file.name}>{file.name}</small>)}<time>{item.time}</time></div>)}</div>{nextTask && <div className="inbox-reminder"><i/><span><b>Follow-up reminder</b><small>{nextTask.title} · {nextTaskWhen}</small></span><Link href="/tasks">Task</Link></div>}<form className="inbox-reply" onSubmit={sendReply}><textarea value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Write a reply…" aria-label="Write a reply"/><div><button type="button" className="inbox-attach" onClick={() => document.getElementById("inbox-attachment")?.click()}><Icon name="plus" size={14}/>Attach</button><input id="inbox-attachment" type="file" hidden onChange={(event) => setAttachment(event.target.files?.[0] || null)}/>{attachment && <small>{attachment.name}</small>}<button type="submit" className="inbox-send" disabled={!reply.trim() && !attachment}>Send <Icon name="arrow" size={14}/></button></div></form></> : <div className="inbox-empty-state"><Icon name={view === "messages" ? "mail" : "bell"} size={30}/><b>{view === "messages" ? "No messages yet" : "No notifications yet"}</b><p>When you start working with leads, conversations and updates will appear here.</p>{view === "messages" && <button type="button" className="inbox-compose-button" onClick={() => setModal(true)}><Icon name="plus" size={14}/>Compose message</button>}</div>}</section>
        <section className="inbox-notification-panel"><header><div><h3>Notifications</h3>{history && <small>Recent notification history</small>}</div><button type="button" onClick={markAllRead}>Mark all read</button></header><div className="inbox-filter-tabs"><button type="button" className={notificationFilter === "All" ? "active" : ""} onClick={() => setNotificationFilter("All")}>All</button><button type="button" className={notificationFilter === "Unread" ? "active" : ""} onClick={() => setNotificationFilter("Unread")}>Unread</button></div><small className="inbox-today-label">{new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }).toUpperCase()}</small><div className="inbox-notifications">{visibleNotifications.map((item) => <Link href={item.href} className={`inbox-notification ${item.unread ? "unread" : ""}`} key={item.id} onClick={() => setNotifications((current) => current.map((notification) => notification.id === item.id ? { ...notification, unread: false } : notification))}><i className={`notification-icon ${item.color}`}><Icon name={item.icon} size={15}/></i><span><b>{item.title}</b><small>{item.detail}</small><time>{item.time}</time></span>{item.unread && <i className="notification-dot"/>}</Link>)}{visibleNotifications.length === 0 && <p className="inbox-empty">You’re all caught up.</p>}</div><button type="button" className="inbox-history-button" onClick={() => { setHistory((current) => !current); setNotificationFilter("All"); }}>{history ? "Hide notification history" : "View notification history"}<Icon name="arrow" size={14}/></button></section>
      </div>
    </section>
    {modal && <div className="inbox-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setModal(false)}><section className="inbox-modal panel" role="dialog" aria-modal="true" aria-labelledby="compose-title"><header><div><h2 id="compose-title">Compose message</h2><p>Start a conversation with a lead.</p></div><button type="button" aria-label="Close" onClick={() => setModal(false)}><Icon name="close" size={18}/></button></header><form onSubmit={sendCompose}><label>To<input required list="inbox-recipients" value={compose.to} onChange={(event) => setCompose({ ...compose, to: event.target.value })} placeholder="Lead or contact name"/><datalist id="inbox-recipients">{messages.map((item) => <option key={item.id} value={item.name}/>)}</datalist></label><label>Message<textarea required value={compose.text} onChange={(event) => setCompose({ ...compose, text: event.target.value })} placeholder="Write your message…"/></label><footer><button type="button" onClick={() => setModal(false)}>Cancel</button><button type="submit" className="inbox-send">Send message <Icon name="arrow" size={14}/></button></footer></form></section></div>}
  </div>;
}
