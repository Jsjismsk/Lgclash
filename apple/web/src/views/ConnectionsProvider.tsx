import { createContext, useContext, type ReactNode } from "react";
import { runtime, type ConnectionSnapshot, type RuntimeStatus } from "@/runtime";
import { useRuntimeResource } from "./useRuntimeResource";

const Connections = createContext<ReturnType<typeof useRuntimeResource<ConnectionSnapshot>> | null>(null);

// The traffic chart and the connections list share one native snapshot per tick.
export function ConnectionsProvider({ status, children }: { status: RuntimeStatus; children: ReactNode }) {
  const snapshot = useRuntimeResource(runtime.connections, status.running, 1000, String(status.startedAt ?? ""));
  return <Connections.Provider value={snapshot}>{children}</Connections.Provider>;
}

export function useConnections() {
  const snapshot = useContext(Connections);
  if (!snapshot) throw new Error("useConnections requires a ConnectionsProvider");
  return snapshot;
}
