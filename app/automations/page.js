import { Suspense } from "react";
import AutomationsBoard from "@/components/AutomationsBoard";

export const metadata = { title: "Automations – Flowbase" };

export default function Page() {
  return <Suspense fallback={null}><AutomationsBoard /></Suspense>;
}
