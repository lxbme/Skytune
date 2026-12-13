import React, { useMemo, useState } from "react";
import { FilePlus2, FolderOpen, Music2, Search } from "lucide-react";
import { DiscoveredSheetItem } from "@/bridge/platform";
import { BUILTIN_SAMPLES } from "@/core/sampleSheets";
import { useStudioStore } from "@/store/studioStore";
import { RibbonMiniBow } from "@/themes/ThemeArtwork";
import { useEffectiveTheme } from "@/themes/useEffectiveTheme";

interface LibrarySidebarProps {
  onOpenSheet: () => void;
  onSelectDiscovered: (item: DiscoveredSheetItem) => void;
}

/**
 * Collapsible Left Library Panel:
 * Adapts smoothly to the active Perform theme pack while automatically reverting
 * to restrained matte studio dark whenever the Edit tab is active.
 */
export const LibrarySidebar: React.FC<LibrarySidebarProps> = ({
  onOpenSheet,
  onSelectDiscovered,
}) => {
  const activeSheetId = useStudioStore((s) => s.activeSheetId);
  const discoveredSheets = useStudioStore((s) => s.discoveredSheets);
  const loadSheet = useStudioStore((s) => s.loadSheet);
  const clearOriginalAudio = useStudioStore((s) => s.clearOriginalAudio);
  const createNewSheet = useStudioStore((s) => s.createNewSheet);

  const { theme, showDecorations } = useEffectiveTheme();
  const useRibbonBadge = theme.buttonLogos.activeTrackBadge === "mini-bow";

  const [query, setQuery] = useState("");
  const normQuery = query.trim().toLowerCase();

  const filteredBuiltins = useMemo(() => {
    if (!normQuery) return BUILTIN_SAMPLES;
    return BUILTIN_SAMPLES.filter(
      (b) =>
        b.title.toLowerCase().includes(normQuery) ||
        b.subtitle.toLowerCase().includes(normQuery) ||
        b.sourceTag.toLowerCase().includes(normQuery)
    );
  }, [normQuery]);

  const filteredDiscovered = useMemo(() => {
    if (!normQuery) return discoveredSheets;
    return discoveredSheets.filter(
      (d) =>
        d.name.toLowerCase().includes(normQuery) ||
        d.category.toLowerCase().includes(normQuery)
    );
  }, [discoveredSheets, normQuery]);

  return (
    <aside className="flex w-[232px] shrink-0 flex-col border-r border-[var(--st-border-subtle)] bg-[var(--st-bg-panel)] select-none transition-colors duration-200">
      {/* Optional Theme Header Ribbon Banner (Perform tab themed only) */}
      {showDecorations && theme.decorations.sidebarHeaderBanner && (
        <div className="flex items-center justify-between border-b border-[var(--st-border-divider)] bg-[var(--st-bg-surface)] px-3 py-1.5 text-[10.5px] font-medium text-[var(--st-accent-l1-text)]">
          <span className="inline-flex items-center gap-1.5">
            <RibbonMiniBow className="h-3 w-4 shrink-0" />
            <span>{theme.decorations.sidebarBannerText || `${theme.name} 曲库`}</span>
          </span>
          <span className="text-[var(--st-accent-tonic)]">✿</span>
        </div>
      )}

      {/* Search Header */}
      <div className="border-b border-[var(--st-border-divider)] p-2.5">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--st-text-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索曲库..."
            className="h-7 w-full rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] pl-8 pr-2.5 text-[12px] text-[var(--st-text-primary)] placeholder-[var(--st-text-muted)] focus:border-[var(--st-accent-l1)] focus:outline-none"
          />
        </div>
      </div>

      {/* Scrollable Track Lists */}
      <div className="flex-1 overflow-y-auto px-2 py-2.5 space-y-4">
        {/* Built-in Samples */}
        <div>
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--st-text-muted)]">
              内置曲目
            </span>
            <span className="tabular-nums text-[10px] text-[var(--st-text-muted)]">
              {filteredBuiltins.length}
            </span>
          </div>
          <div className="space-y-0.5">
            {filteredBuiltins.map((item) => {
              const active = activeSheetId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    clearOriginalAudio();
                    loadSheet(item.load(), item.id);
                  }}
                  className={`group flex w-full flex-col rounded-md px-2.5 py-2 text-left transition-colors cursor-pointer ${
                    active
                      ? "bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
                      : "text-[var(--st-text-secondary)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="flex min-w-0 items-center gap-1">
                      {active && useRibbonBadge && (
                        <RibbonMiniBow className="h-2.5 w-3.5 shrink-0" />
                      )}
                      <span
                        className={`truncate text-[12px] font-medium ${
                          active ? "text-[var(--st-text-primary)]" : "text-[var(--st-text-body)]"
                        }`}
                      >
                        {item.title}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                        active
                          ? "bg-[var(--st-accent-l1-soft)] text-[var(--st-accent-l1-text)]"
                          : "bg-[var(--st-bg-elevated)] text-[var(--st-text-secondary)]"
                      }`}
                    >
                      {item.keyName}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--st-text-muted)]">
                    <span className="truncate">{item.subtitle}</span>
                    <span>·</span>
                    <span className="tabular-nums">{item.bpm} BPM</span>
                    <span>·</span>
                    <span className="tabular-nums">{item.noteCount}音</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Local Auto-Discovered Repo Sheets */}
        {discoveredSheets.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center justify-between px-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--st-text-muted)]">
                本地曲库
              </span>
              <span className="tabular-nums text-[10px] text-[var(--st-text-muted)]">
                {filteredDiscovered.length}
              </span>
            </div>
            <div className="space-y-0.5">
              {filteredDiscovered.map((item) => {
                const active = activeSheetId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectDiscovered(item)}
                    className={`flex w-full flex-col rounded-md px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                      active
                        ? "bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
                        : "text-[var(--st-text-secondary)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="flex min-w-0 items-center gap-1">
                        {active && useRibbonBadge && (
                          <RibbonMiniBow className="h-2.5 w-3.5 shrink-0" />
                        )}
                        <span className="truncate text-[12px] font-medium">{item.name}</span>
                      </span>
                      {item.pairedAudioPath && (
                        <Music2
                          className="h-3 w-3 shrink-0 text-[var(--st-status-ok)]"
                          aria-label="已关联原曲音频"
                        />
                      )}
                    </div>
                    <div className="mt-0.5 text-[10px] text-[var(--st-text-muted)]">
                      {item.category}
                      {item.pairedAudioPath ? " · 含原曲对照" : ""}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {filteredBuiltins.length === 0 && filteredDiscovered.length === 0 && (
          <div className="px-3 py-6 text-center text-[11px] text-[var(--st-text-muted)]">
            未找到匹配曲目
          </div>
        )}
      </div>

      {/* Sidebar Footer Actions */}
      <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--st-border-divider)] p-2">
        <button
          type="button"
          onClick={onOpenSheet}
          className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] text-[11px] font-medium text-[var(--st-text-body)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] transition-colors cursor-pointer"
        >
          <FolderOpen className="h-3.5 w-3.5 text-[var(--st-text-secondary)]" />
          <span>打开谱子</span>
        </button>
        <button
          type="button"
          onClick={createNewSheet}
          className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] text-[11px] font-medium text-[var(--st-text-body)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] transition-colors cursor-pointer"
          title="创建空白琴谱并进入编辑器"
        >
          <FilePlus2 className="h-3.5 w-3.5 text-[var(--st-text-secondary)]" />
          <span>新建谱子</span>
        </button>
      </div>
    </aside>
  );
};
