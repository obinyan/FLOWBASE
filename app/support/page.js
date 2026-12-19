import { Suspense } from "react";
import SupportBoard from "@/components/SupportBoard";

export const metadata = { title: "Support – Flowbase" };

export default function Page() {
  return <Suspense fallback={null}><SupportBoard /></Suspense>;
}
