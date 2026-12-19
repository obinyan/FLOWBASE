import ReportsBoard from "@/components/ReportsBoard";

export const metadata = { title: "Reports – Flowbase" };

export default async function ReportsPage({ searchParams }) {
  const params = (await searchParams) || {};
  return <ReportsBoard initialView={params.view === "work" ? "work" : "sales"} />;
}
