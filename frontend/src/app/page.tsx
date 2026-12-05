import { TaskBoard } from "@/components/TaskBoard";

export default function HomePage() {
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "3rem 1.5rem" }}>
      <header style={{ marginBottom: "2rem" }}>
        <p style={{ color: "#38bdf8", fontSize: "0.875rem", fontWeight: 600, margin: 0 }}>
          Next.js + .NET 10 gRPC-Web
        </p>
        <h1 style={{ fontSize: "2rem", margin: "0.25rem 0 0.5rem" }}>
          Enterprise Task Board
        </h1>
        <p style={{ color: "#94a3b8", margin: 0 }}>
          Backed by Protobuf contracts, gRPC-Web transport, and layered testing.
        </p>
      </header>
      <TaskBoard />
    </main>
  );
}
