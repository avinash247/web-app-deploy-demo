"use client";

import { useEffect, useId, type ReactNode } from "react";
import { CloseIcon } from "./Icons";
import styles from "./Workspace.module.css";

interface DrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

export function Drawer({ open, title, subtitle, icon, onClose, children }: DrawerProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className={styles.drawerBackdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={styles.drawerPanel}
      >
        <div className={styles.drawerHeader}>
          <div className={styles.drawerTitleGroup}>
            {icon}
            <div>
              <h3 id={titleId} className={styles.drawerTitle}>
                {title}
              </h3>
              {subtitle && <p className={styles.drawerSubtitle}>{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className={styles.drawerCloseButton}
          >
            <CloseIcon />
          </button>
        </div>
        <div className={styles.drawerBody}>{children}</div>
      </aside>
    </div>
  );
}
