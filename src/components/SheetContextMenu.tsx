import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertTriangle, X } from "lucide-react";

export type ContextMenuEntry =
  | { type: "divider"; id: string }
  | {
      type: "item";
      id: string;
      label: string;
      icon?: React.ReactNode;
      shortcut?: string;
      disabled?: boolean;
      danger?: boolean;
      onSelect: () => void;
    };

interface SheetContextMenuProps {
  x: number;
  y: number;
  entries: ContextMenuEntry[];
  onClose: () => void;
}

/**
 * Viewport-clamped, theme-aware right-click context menu for sheet library items.
 */
export const SheetContextMenu: React.FC<SheetContextMenuProps> = ({
  x,
  y,
  entries,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const clampedLeft = Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad));
    const clampedTop = Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad));
    setPos({ left: clampedLeft, top: clampedTop });
  }, [x, y, entries.length]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    const onWindowBlur = () => onClose();

    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: pos.left, top: pos.top }}
      className="fixed z-50 min-w-[178px] rounded-lg border border-[var(--st-border-strong)] bg-[var(--st-bg-elevated)] py-1 text-[11.5px] text-[var(--st-text-body)] shadow-2xl backdrop-blur-sm select-none"
    >
      {entries.map((entry) => {
        if (entry.type === "divider") {
          return (
            <div
              key={entry.id}
              className="my-1 h-px bg-[var(--st-border-divider)]"
              role="separator"
            />
          );
        }
        return (
          <button
            key={entry.id}
            type="button"
            role="menuitem"
            disabled={entry.disabled}
            onClick={() => {
              if (entry.disabled) return;
              onClose();
              entry.onSelect();
            }}
            className={`flex w-full items-center justify-between gap-3 px-2.5 py-1.5 text-left transition-colors ${
              entry.disabled
                ? "opacity-35 cursor-not-allowed"
                : entry.danger
                  ? "text-[var(--st-status-danger-text)] hover:bg-[var(--st-status-danger-soft)] hover:text-[var(--st-status-danger)] cursor-pointer"
                  : "text-[var(--st-text-body)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] cursor-pointer"
            }`}
          >
            <span className="flex items-center gap-2">
              {entry.icon && (
                <span
                  className={
                    entry.danger ? "text-[var(--st-status-danger)]" : "text-[var(--st-text-secondary)]"
                  }
                >
                  {entry.icon}
                </span>
              )}
              <span>{entry.label}</span>
            </span>
            {entry.shortcut && (
              <span className="font-mono text-[10px] text-[var(--st-text-muted)]">
                {entry.shortcut}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

interface ConfirmDeleteSheetDialogProps {
  displayName: string;
  fileName: string;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Compact theme-aware confirmation modal before removing a file from `sheets/`.
 */
export const ConfirmDeleteSheetDialog: React.FC<ConfirmDeleteSheetDialogProps> = ({
  displayName,
  fileName,
  onCancel,
  onConfirm,
}) => {
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    confirmBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-sheet-title"
        className="w-full max-w-[340px] rounded-xl border border-[var(--st-border-strong)] bg-[var(--st-bg-elevated)] p-4 text-[12px] text-[var(--st-text-body)] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--st-status-danger-soft)] text-[var(--st-status-danger)]">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <h2
              id="delete-sheet-title"
              className="text-[13px] font-semibold text-[var(--st-text-primary)]"
            >
              删除曲库曲谱
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded p-1 text-[var(--st-text-muted)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] cursor-pointer"
            aria-label="关闭"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <p className="mt-2.5 leading-relaxed text-[var(--st-text-secondary)]">
          确定要从 <span className="font-mono text-[var(--st-text-body)]">sheets</span>{" "}
          目录中删除{" "}
          <span className="font-medium text-[var(--st-text-primary)]">「{displayName}」</span>{" "}
          吗？此操作将移除本地副本文件。
        </p>
        <div className="mt-2 truncate rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] px-2.5 py-1 font-mono text-[10.5px] text-[var(--st-text-muted)]">
          {fileName}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-7 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-surface)] px-3 text-[11.5px] font-medium text-[var(--st-text-body)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] transition-colors cursor-pointer"
          >
            取消
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            onClick={onConfirm}
            className="h-7 rounded-md border border-[var(--st-status-danger)]/50 bg-[var(--st-status-danger)] px-3 text-[11.5px] font-medium text-white hover:brightness-110 transition-all cursor-pointer"
          >
            确认删除
          </button>
        </div>
      </div>
    </div>
  );
};
