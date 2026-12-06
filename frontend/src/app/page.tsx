import { TaskBoard } from "@/components/TaskBoard";

export default function HomePage() {
  return (
    <main style={{ maxWidth: 920, margin: "0 auto", padding: "2.25rem 1.25rem 3.5rem" }}>
      <header style={{ marginBottom: "1.5rem" }}>
        <p
          style={{
            color: "#7dd3fc",
            fontSize: "0.8125rem",
            fontWeight: 700,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            margin: 0,
          }}
        >
          task-event-manager-flow · Next.js 16 · .NET 10 gRPC-Web · Envoy Gateway
        </p>
        <h1 style={{ fontSize: "2rem", margin: "0.3rem 0 0.45rem", letterSpacing: "-0.02em" }}>
          Nudge
        </h1>
        <p style={{ color: "#cbd5e1", margin: 0, fontSize: "0.95rem" }}>
          Plan To-Dos, track daily progress, and manage scheduled events with zero-drift Protobuf contracts.
        </p>
      </header>
      <TaskBoard />
    </main>
  );
}
