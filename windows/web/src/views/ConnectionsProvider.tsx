import { createContext, useContext, useMemo, type ReactNode } from "react";
import { runtime, type RuntimeStatus } from "@/runtime";
import { createConnectionReader } from "./connectionTraffic";
import { useRuntimeResource } from "./useRuntimeResource";

const Connections = createContext<ReturnType<typeof useConnectionSnapshot> | null>(null);

// The traffic chart and the connections list share one native snapshot per tick.
function useConnectionSnapshot(status: RuntimeStatus) {
  const read = useMemo(() => createConnectionReader(runtime.connections), [status.running, status.startedAt]);
  return useRuntimeResource(read, status.running, 1000, String(status.startedAt ?? ""));
}

export function ConnectionsProvider({ status, children }: { status: RuntimeStatus; children: ReactNode }) {
  const snapshot = useConnectionSnapshot(status);
  return <Connections.Provider value={snapshot}>{children}</Connections.Provider>;
}

export function useConnections() {
  const snapshot = useContext(Connections);
  if (!snapshot) throw new Error("useConnections requires a ConnectionsProvider");
  return snapshot;
}
