import { createContext, useContext, useMemo, type ReactNode } from "react";
import { runtime, type RuntimeStatus } from "@/runtime";
import { createConnectionReader } from "./connectionTraffic";
import { useRuntimeResource } from "./useRuntimeResource";

const Connections = createContext<ReturnType<typeof useConnectionSnapshot> | null>(null);

// Only the table needs per-connection metadata. The overview and other
// routes keep the rolling chart up to date with a pair of session totals.
function useConnectionSnapshot(status: RuntimeStatus, details: boolean) {
  const read = useMemo(() => createConnectionReader(() => runtime.connections(!details)),
    [status.running, status.startedAt, details]);
  // A fresh scope avoids showing a totals-only response as an empty table.
  const scope = JSON.stringify([status.startedAt, details]);
  const interval = details || status.platform !== "windows" ? 1000 : 500;
  return useRuntimeResource(read, status.running, interval, scope);
}

export function ConnectionsProvider({ status, details, children }: {
  status: RuntimeStatus; details: boolean; children: ReactNode;
}) {
  const snapshot = useConnectionSnapshot(status, details);
  return <Connections.Provider value={snapshot}>{children}</Connections.Provider>;
}

export function useConnections() {
  const snapshot = useContext(Connections);
  if (!snapshot) throw new Error("useConnections requires a ConnectionsProvider");
  return snapshot;
}
