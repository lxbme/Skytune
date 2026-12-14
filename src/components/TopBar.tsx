import React from "react";
import {
  FolderOpen,
  Gamepad2,
  PanelLeft,
  Pencil,
  Play,
} from "lucide-react";
import { NotationMode } from "@/core/skyTheory";
import { useStudioStore, WorkspaceTab } from "@/store/studioStore";
import { RibbonEarsBrandLogo, ThemeScallopTrim } from "@/themes/ThemeArtwork";
import { ThemePicker } from "@/themes/ThemePicker";
import { useEffectiveTheme } from "@/themes/useEffectiveTheme";

interface TopBarProps {
  onOpenSheet: () => void;
}

/**
 * Clean 44px Studio Top Chrome:
 * Left: Library toggle & active document identity (with themed brand logo on Perform tab)
 * Center: Primary Workspace Tabs (Perform vs Edit)
 * Right: Global notation mode, quick open, Perform Theme Pack picker & Auto-Play dock toggle, window pin
 */
export const TopBar: React.FC<TopBarProps> = ({ onOpenSheet }) => {
  const activeTab = useStudioStore((s) => s.activeTab);
  const libraryOpen = useStudioStore((s) => s.libraryOpen);
  const autoPlayDockOpen = useStudioStore((s) => s.autoPlayDockOpen);
  const sheet = useStudioStore((s) => s.sheet);
  const isDirty = useStudioStore((s) => s.isDirty);
  const notationMode = useStudioStore((s) => s.notationMode);
  const autoPlayState = useStudioStore((s) => s.autoPlayState);

  const setActiveTab = useStudioStore((s) => s.setActiveTab);
  const toggleLibraryOpen = useStudioStore((s) => s.toggleLibraryOpen);
  const toggleAutoPlayDockOpen = useStudioStore((s) => s.toggleAutoPlayDockOpen);
  const setNotationMode = useStudioStore((s) => s.setNotationMode);
  const setPcKeyLayout = useStudioStore((s) => s.setPcKeyLayout);

  const { theme, showDecorations } = useEffectiveTheme();

  const isAutoPlaying =
    autoPlayState.status === "playing" ||
    autoPlayState.status === "countdown" ||
    autoPlayState.status === "paused";

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode }> = [
    { id: "perform", label: "演奏", icon: <Play className="h-3.5 w-3.5" /> },
    { id: "edit", label: "编辑", icon: <Pencil className="h-3.5 w-3.5" /> },
  ];

  const isRibbonBrand = theme.buttonLogos.brandLogo === "ribbon-ears";

  return (
    <header className="relative z-30 grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-[var(--st-border-subtle)] bg-[var(--st-bg-surface)] px-3 select-none transition-colors duration-200">
      {/* Left: Library toggle + Brand emblem + Active sheet title */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={toggleLibraryOpen}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer ${
            libraryOpen
              ? "border-[var(--st-border-strong)] bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
              : "border-transparent text-[var(--st-text-secondary)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)]"
          }`}
          title={libraryOpen ? "收起曲库侧边栏" : "展开曲库侧边栏"}
        >
          <PanelLeft className="h-4 w-4" />
        </button>

        {isRibbonBrand ? (
          <div className="flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] px-2 py-0.5">
            <RibbonEarsBrandLogo className="h-4 w-4 shrink-0" />
            <span className="text-[11.5px] font-bold tracking-tight text-[var(--st-accent-l1-text)]">
              Sky-Tune
            </span>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-1.5">
            <img
              src="/app-icon.png"
              alt=""
              className="h-4 w-4 shrink-0 object-contain"
              draggable={false}
            />
            <span className="text-[12px] font-semibold tracking-tight text-[var(--st-text-secondary)]">
              Sky-Tune
            </span>
          </div>
        )}
        <span className="text-[var(--st-border-strong)]">/</span>

        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="truncate text-[13px] font-medium text-[var(--st-text-primary)]"
            title={sheet.name}
          >
            {sheet.name}
          </span>
          {isDirty && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--st-accent-tonic)]"
              title="有未保存的编辑更改"
            />
          )}
        </div>
      </div>

      {/* Center: Primary Workspace Tabs (Perform | Edit) */}
      <nav
        aria-label="工作区切换"
        className="inline-flex items-center rounded-lg border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] p-0.5"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-4 py-1 text-[12px] font-medium transition-colors cursor-pointer ${
                active
                  ? "bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
                  : "text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)]"
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Global Notation + Quick Open + Contextual Theme Picker & Auto-Play Dock + Pin */}
      <div className="flex items-center justify-end gap-2">
        <select
          value={notationMode}
          onChange={(e) => {
            const m = e.target.value as NotationMode;
            setNotationMode(m);
            if (m === "yuiop" || m === "qwert" || m === "12345") {
              setPcKeyLayout(m);
            }
          }}
          className="h-7 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] px-2 text-[11px] text-[var(--st-text-body)] hover:border-[var(--st-border-strong)] focus:border-[var(--st-accent-l1)] focus:outline-none cursor-pointer"
          title="切换琴键显示标注"
        >
          <option value="jianpu">简谱 1-7</option>
          <option value="abc">光遇 A1-C5</option>
          <option value="yuiop">键位 YUIOP</option>
          <option value="qwert">键位 QWERT</option>
          <option value="12345">键位 12345</option>
        </select>

        <button
          type="button"
          onClick={onOpenSheet}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] px-2.5 text-[11px] font-medium text-[var(--st-text-body)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] transition-colors cursor-pointer"
          title="导入本地琴谱并自动保存到 sheets 曲库 (.skytune / .json / UTF-16 .txt) (Ctrl+O)"
        >
          <FolderOpen className="h-3.5 w-3.5 text-[var(--st-text-secondary)]" />
          <span className="hidden sm:inline">导入</span>
        </button>

        {/* Theme Pack Picker — Perform tab only so Edit tab stays clean & professional */}
        {activeTab === "perform" && <ThemePicker />}

        {activeTab === "perform" && (
          <button
            type="button"
            onClick={toggleAutoPlayDockOpen}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
              isAutoPlaying
                ? "border-[var(--st-status-ok)]/50 bg-[var(--st-status-ok-soft)] text-[var(--st-status-ok)]"
                : autoPlayDockOpen
                  ? "border-[var(--st-border-strong)] bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
                  : "border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)]"
            }`}
            title="展开或收起 PC 窗口自动弹奏面板 (F8 急停 / F9 暂停)"
          >
            <Gamepad2 className="h-3.5 w-3.5" />
            <span className="hidden md:inline">
              {autoPlayState.status === "playing"
                ? "弹奏中"
                : autoPlayState.status === "countdown"
                  ? `倒计时 ${autoPlayState.countdownRemaining}s`
                  : autoPlayState.status === "paused"
                    ? "已暂停"
                    : "自动弹奏"}
            </span>
          </button>
        )}
      </div>

      {/* Delicate scalloped lace trim when themed decorations are enabled */}
      {showDecorations && theme.decorations.topBarAccent && <ThemeScallopTrim position="bottom" />}
    </header>
  );
};
