import { Suspense } from "react";
import ProjectsBoard from "@/components/ProjectsBoard";

export const metadata = { title: "Projects – Flowbase" };

export default function Page() {
  return <Suspense fallback={null}><ProjectsBoard /></Suspense>;
}
