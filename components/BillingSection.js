"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "@/components/Icons";
import { confirmAction } from "@/components/ConfirmDialog";
import { useAccess } from "@/components/EditAccess";
import { createClient } from "@/lib/supabase/client";
import { ensureWorkspace } from "@/lib/workspace";
import { PLAN_ROWS, naira, planHeadPrice, planPriceText, usagePercent, yearlySavingMonths } from "@/lib/plans";

// Settings → Plan & billing. Shows the workspace's plan, what it is using, and the plans
// to choose from. Team and Business have one 14-day free trial per workspace. Payment is
// not live yet: choosing a paid plan (monthly or yearly) sends a request that PlugNet
// confirms after payment by transfer.
export default function BillingSection({ onNotice }) {
  const access = useAccess();
  const clientRef = useRef(null);
  const db = () => (clientRef.current ||= createClient());
  const [workspaceId, setWorkspaceId] = useState(null);
  const [billing, setBilling] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [cycle, setCycle] = useState("monthly");
  const isOwner = access.role === "owner";

  const load = useCallback(async () => {
    setError("");
    try {
      const id = await ensureWorkspace();
      setWorkspaceId(id);
      const { data, error: rpcError } = await db().rpc("workspace_billing", { ws: id });
      if (rpcError) throw rpcError;
      setBilling(data);
    } catch (loadError) {
      setError(/workspace_billing|function/i.test(loadError?.message || "") ? "Plans aren't set up on the server yet." : loadError?.message || "Your plan could not be loaded.");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const canTrial = (p) => !!p?.trial_days && !billing?.trial_used && billing?.effective_plan === "solo";

  const startTrial = async (plan) => {
    if (!workspaceId || busy) return;
    const target = billing.plans.find((p) => p.code === plan);
    if (!(await confirmAction({ title: `Start your free ${target.name} trial?`, message: `You get ${target.name} free for ${target.trial_days} days. No payment needed. If you don't pay before it ends, the workspace goes back to Solo. Each workspace gets one free trial.`, confirmLabel: "Start free trial" }))) return;
    setBusy(plan);
    try {
      const { data, error: rpcError } = await db().rpc("start_plan_trial", { ws: workspaceId, p_plan: plan });
      if (rpcError) throw rpcError;
      setBilling(data); onNotice?.(`Your ${target.name} trial has started.`);
    } catch (trialError) { onNotice?.(trialError.message || "The trial could not be started."); }
    setBusy("");
  };

  const choose = async (plan) => {
    if (!workspaceId || busy) return;
    const target = billing.plans.find((p) => p.code === plan);
    if (plan === "solo") {
      if (!(await confirmAction({ title: "Move to Solo?", message: "Solo is free for one person with up to 100 clients and businesses. Assigning, roles and campaigns stop working once billing is switched on.", confirmLabel: "Move to Solo" }))) return;
    }
    const payCycle = target?.yearly_price_kobo ? cycle : "monthly";
    setBusy(plan);
    try {
      const { data, error: rpcError } = await db().rpc("request_plan_cycle", { ws: workspaceId, p_plan: plan, p_cycle: payCycle });
      if (rpcError) throw rpcError;
      setBilling(data);
      onNotice?.(plan === "solo" ? "Your workspace is on Solo." : plan === "enterprise" ? "Enterprise request sent. PlugNet will contact you." : `${target?.name} (${payCycle}) request sent. Pay by transfer and PlugNet will switch you over.`);
    } catch (requestError) { onNotice?.(requestError.message || "The plan could not be changed."); }
    setBusy("");
  };

  const cancelRequest = async () => {
    setBusy("cancel");
    try {
      const { data, error: rpcError } = await db().rpc("cancel_plan_request", { ws: workspaceId });
      if (rpcError) throw rpcError;
      setBilling(data); onNotice?.("Plan request cancelled.");
    } catch (cancelError) { onNotice?.(cancelError.message || "The request could not be cancelled."); }
    setBusy("");
  };

  if (error) return <div className="billing-empty"><Icon name="help" size={16} /> {error}</div>;
  if (!billing) return <div className="billing-empty">Loading your plan…</div>;

  const plans = billing.plans || [];
  const current = plans.find((p) => p.code === billing.effective_plan) || plans[0];
  const requested = plans.find((p) => p.code === billing.requested_plan);
  const lapsed = billing.plan !== billing.effective_plan;
  const trialEnded = lapsed && billing.on_trial;
  const onTrial = billing.on_trial && !lapsed;
  const paidUntil = billing.paid_until ? new Date(billing.paid_until).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
  const saving = yearlySavingMonths(plans);
  const requestedPrice = requested && requested.price_kobo ? (billing.requested_cycle === "yearly" && requested.yearly_price_kobo ? `${naira(requested.yearly_price_kobo)} a year` : `${naira(requested.price_kobo)} a month`) : "";

  return (
    <div className="billing">
      {!billing.enforced && <div className="billing-banner"><Icon name="checkCircle" size={16} /><span><strong>Everything is open while payments are being set up.</strong> Your plan&apos;s limits will apply once paid plans go live. You&apos;ll be told before that happens.</span></div>}

      <div className="billing-current">
        <div className="billing-current-head">
          <span className="settings-row-icon"><Icon name="card" size={17} /></span>
          <span className="settings-row-copy"><strong>{current?.name} plan</strong><small>{onTrial ? `Free trial · ends ${paidUntil}` : <>{planPriceText(current, billing.extra_people)}{paidUntil && current?.code !== "solo" ? ` · paid until ${paidUntil}` : ""}</>}</small></span>
          {onTrial && <span className="billing-pill">Free trial</span>}
          {lapsed && <span className="billing-pill warn">{trialEnded ? "Trial ended" : "Payment overdue"}</span>}
        </div>
        <div className="billing-usage">
          <Usage label="People" used={billing.people_used} allowed={billing.people_allowed} hint="Active members and pending invites" />
          <Usage label="Clients and businesses" used={billing.clients_used} allowed={billing.clients_allowed} hint="Archived records don't count" />
        </div>
        {requested && <div className="billing-request"><Icon name="clock" size={15} /><span>You asked to move to <strong>{requested.name}</strong>{requestedPrice ? ` (${billing.requested_cycle === "yearly" ? "yearly" : "monthly"}, ${requestedPrice})` : ""}. {requested.code === "enterprise" ? "PlugNet will contact you." : "PlugNet will switch you over once your transfer arrives."}</span>{isOwner && <button type="button" className="settings-text-button" disabled={!!busy} onClick={cancelRequest}>Cancel request</button>}</div>}
      </div>

      {onTrial && <div className="billing-request"><Icon name="clock" size={15} /><span>Your free {current?.name} trial ends on <strong>{paidUntil}</strong>. To keep {current?.name}, choose it below and pay by transfer; otherwise the workspace goes back to Solo.</span></div>}
      {trialEnded && <div className="billing-request"><Icon name="clock" size={15} /><span>Your free trial has ended, so the workspace is back on Solo. Choose a plan below to pay and continue.</span></div>}

      {saving > 0 && <div className="billing-cycle" role="group" aria-label="Billing period">
        <button type="button" className={cycle === "monthly" ? "on" : ""} aria-pressed={cycle === "monthly"} onClick={() => setCycle("monthly")}>Monthly</button>
        <button type="button" className={cycle === "yearly" ? "on" : ""} aria-pressed={cycle === "yearly"} onClick={() => setCycle("yearly")}>Yearly <small>{saving} months free</small></button>
      </div>}

      <div className="billing-table-wrap">
        <table className="billing-table">
          <thead><tr><th scope="col"><span className="sr-only">Feature</span></th>{plans.map((p) => <th scope="col" key={p.code} className={p.code === current?.code ? "current" : ""}><strong>{p.name}</strong><small>{planHeadPrice(p, cycle)}</small></th>)}</tr></thead>
          <tbody>
            {PLAN_ROWS.map((row) => <tr key={row.label}><th scope="row">{row.label}</th>{plans.map((p) => { const v = row.value(p); return <td key={p.code} className={p.code === current?.code ? "current" : ""}>{v === true ? <Icon name="check" size={15} /> : v === false ? <span className="billing-no" aria-label="No">—</span> : v}</td>; })}</tr>)}
            <tr className="billing-actions"><th scope="row"><span className="sr-only">Choose</span></th>{plans.map((p) => <td key={p.code} className={p.code === current?.code ? "current" : ""}>{p.code === billing.requested_plan ? <span className="billing-pill">Requested</span>
              : p.code === current?.code && !lapsed && !onTrial ? <span className="billing-pill">Current plan</span>
              : !isOwner ? (p.code === current?.code && !lapsed ? <span className="billing-pill">{onTrial ? "On trial" : "Current plan"}</span> : null)
              : p.code === current?.code && onTrial ? <button type="button" className="settings-button" disabled={!!busy} onClick={() => choose(p.code)}>{busy === p.code ? "Sending…" : `Keep ${p.name}`}</button>
              : canTrial(p) ? <span className="billing-choice"><button type="button" className="settings-button" disabled={!!busy} onClick={() => startTrial(p.code)}>{busy === p.code ? "Starting…" : "Start free trial"}</button><button type="button" className="settings-text-button" disabled={!!busy} onClick={() => choose(p.code)}>or pay now</button></span>
              : <button type="button" className="settings-button" disabled={!!busy} onClick={() => choose(p.code)}>{busy === p.code ? "Sending…" : p.code === "enterprise" ? "Contact us" : p.code === "solo" ? "Move to Solo" : `Choose ${p.name}`}</button>}</td>)}</tr>
          </tbody>
        </table>
      </div>

      <div className="billing-pay"><Icon name="lock" size={15} /><span><strong>How to pay</strong>{billing.payment_details ? ` ${billing.payment_details}` : " Online payment is coming soon. For now, choose a plan and PlugNet will send you transfer details."}{billing.contact ? <> Questions: <a href={`mailto:${billing.contact}`}>{billing.contact}</a></> : null}</span></div>
      {!isOwner && <p className="billing-note">Only the workspace owner can change the plan.</p>}
    </div>
  );
}

function Usage({ label, used, allowed, hint }) {
  const pct = usagePercent(used, allowed);
  return (
    <div className="billing-meter">
      <div className="billing-meter-top"><strong>{label}</strong><span>{allowed == null ? `${used} · no limit` : `${used} of ${allowed}`}</span></div>
      <div className={`billing-bar ${pct >= 100 ? "full" : pct >= 80 ? "near" : ""}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={allowed == null ? 0 : Math.min(100, pct)}><i style={{ width: `${allowed == null ? 4 : Math.min(100, pct)}%` }} /></div>
      <small>{hint}</small>
    </div>
  );
}
