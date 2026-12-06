import { TaskBoard } from "@/components/TaskBoard";
import styles from "@/components/Workspace.module.css";

export default function HomePage() {
  return (
    <main className={styles.pageShell}>
      <TaskBoard />
    </main>
  );
}
