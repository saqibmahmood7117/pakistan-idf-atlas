import type { ReactNode } from "react";
import AnalysisWorkspace from "../analysis-workspace";
import "leaflet/dist/leaflet.css";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <><AnalysisWorkspace kpkOnly={process.env.ATLAS_COVERAGE?.trim().toLowerCase() === "kpk"} />{children}</>;
}
