-- Flowbase: switching on charging (bank transfer for now, Paystack later).
-- Not a migration: run these steps one at a time in Flowbase's Supabase SQL editor, reading each result.
-- Needs 202612240001_pricing.sql and 202612300002_billing_alerts.sql to have been run first.
--
-- What changes when charging is on:
--   * Solo (free): 1 person, 100 clients and businesses, no campaigns, no team board.
--   * Team ₦15,000 a month (5 people) and Business ₦45,000 a month (15 people) come with one 14-day free trial,
--     started by the workspace owner in Settings → Billing.
--   * Limits apply to NEW actions only (inviting a person, adding a client, starting a campaign).
--     Nothing anyone already has is deleted.

-- ---------------------------------------------------------------- 1. How people pay (shown on the Billing page)
-- Fill in the bank name and account number, then run.
update public.flowbase_settings
set payment_details = 'Bank transfer to PLUG-NET WEB ENTERPRISE · [Bank name] · [Account number]. Use your workspace name as the reference, then send the receipt to plugnetwebenterprise@gmail.com or WhatsApp +234 903 181 0995. Your plan is switched on the same day.',
    contact = 'plugnetwebenterprise@gmail.com'
where id;

-- ---------------------------------------------------------------- 2. Who is on Flowbase today
-- Read this list before step 4. Anyone with more than 1 person or 100 clients would be over Solo's limits.
select w.name as workspace, w.id as workspace_id, w.created_at::date as since,
       pr.email as owner_email,
       private.effective_plan(w.id) as plan_now,
       private.people_used(w.id) as people,
       private.clients_used(w.id) as clients,
       (select count(*) from public.leads l where l.workspace_id = w.id) as records
from public.workspaces w
left join public.workspace_members m on m.workspace_id = w.id and m.role = 'owner' and m.status = 'active'
left join public.profiles pr on pr.id = m.user_id
order by people desc, records desc;

-- ---------------------------------------------------------------- 3. Your own workspaces: Enterprise (no limits, never expires)
-- Paste your workspace id(s) from step 2.
-- select public.admin_set_workspace_plan('<your workspace id>', 'enterprise', 1, 0);

-- ---------------------------------------------------------------- 4. Optional: a fair start for people already using it as a team
-- Gives an existing workspace the 14-day Team trial now, so nothing stops working without warning.
-- They get the trial reminders (3 days before, last day) and you get the usual email.
-- update public.workspace_plans
-- set plan_code = 'team', on_trial = true, trial_used = true, paid_until = now() + interval '14 days',
--     requested_plan = null, requested_at = null, requested_by = null, requested_cycle = null, updated_at = now()
-- where workspace_id = '<workspace id>';

-- ---------------------------------------------------------------- 5. Switch charging on
update public.flowbase_settings set billing_enforced = true where id;

-- ---------------------------------------------------------------- After a payment arrives
-- The email Flowbase sends you has this line ready with the right workspace id:
-- select public.admin_set_workspace_plan('<workspace id>', 'team', 1, 0);    -- Team, monthly
-- select public.admin_set_workspace_plan('<workspace id>', 'team', 12, 0);   -- Team, yearly (paid for 10 months)
-- select public.admin_set_workspace_plan('<workspace id>', 'business', 1, 0);
-- Extra people beyond the plan's included number: the last argument, e.g. 2 extra on Team = 'team', 1, 2.

-- ---------------------------------------------------------------- To switch charging off again
-- update public.flowbase_settings set billing_enforced = false where id;
