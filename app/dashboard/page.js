import DashboardActivity from "@/components/DashboardActivity";
import DashboardOverview from "@/components/DashboardOverview";
import { PriorityLeads, TodayAgenda } from "@/components/DashboardHighlights";

export default function Dashboard() {
  return (
    <>
      <DashboardOverview />

      <div className="mid">
        <TodayAgenda />
        <PriorityLeads />
      </div>

      <DashboardActivity />
    </>
  );
}
