import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Magnet, Sparkles, Trash2 } from "lucide-react";
import { skyAudioEngine } from "@/audio/audioEngine";
import {
  formatTimeMs,
  PITCH_LEVEL_LABELS_CN,
  SKY_ABC_LABELS,
  SKY_JIANPU_LABELS,
  skyKeyToNoteName,
} from "@/core/skyTheory";
import { useStudioStore } from "@/store/studioStore";

/**
 * Context-Sensitive Right Inspector Panel for Edit Workspace (MuseScore Studio 4 / Ableton Inspector inspired):
 * - When notes are selected: precise Note Properties & batch transpose / layer / quantize controls
 * - When nothing is selected: Sheet Metadata (Name, Author, BPM, Key) & global cleanup utilities
 */
export const NoteInspector: React.FC = () => {
  const sheet = useStudioStore((s) => s.sheet);
  const pitchLevel = useStudioStore((s) => s.pitchLevel);
  const selectedNoteIds = useStudioStore((s) => s.selectedNoteIds);
  const editorSnapDiv = useStudioStore((s) => s.editorSnapDiv);

  const moveNotes = useStudioStore((s) => s.moveNotes);
  const updateNotesLayer = useStudioStore((s) => s.updateNotesLayer);
  const transposeNotes = useStudioStore((s) => s.transposeNotes);
  const nudgeNotesTime = useStudioStore((s) => s.nudgeNotesTime);
  const quantizeNotes = useStudioStore((s) => s.quantizeNotes);
  const deleteNotes = useStudioStore((s) => s.deleteNotes);
  const clearSelection = useStudioStore((s) => s.clearSelection);
  const updateSheetMeta = useStudioStore((s) => s.updateSheetMeta);
  const shiftAllNotesMs = useStudioStore((s) => s.shiftAllNotesMs);
  const dedupeNotes = useStudioStore((s) => s.dedupeNotes);
  const setToast = useStudioStore((s) => s.setToast);

  const [globalShiftMs, setGlobalShiftMs] = useState(50);

  const selectedNotes = useMemo(() => {
    if (selectedNoteIds.length === 0) return [];
    const set = new Set(selectedNoteIds);
    return sheet.notes.filter((n) => set.has(n.id));
  }, [sheet.notes, selectedNoteIds]);

  const stats = useMemo(() => {
    let l1 = 0;
    let l2 = 0;
    for (const n of sheet.notes) {
      if (n.layer === 1) l1 += 1;
      else l2 += 1;
    }
    return { l1, l2, total: sheet.notes.length };
  }, [sheet.notes]);

  const stepMs =
    editorSnapDiv === 0 ? 25 : Math.round(60000 / Math.max(30, sheet.bpm) / editorSnapDiv);

  const single = selectedNotes.length === 1 ? selectedNotes[0] : null;
  const beatMs = 60000 / Math.max(30, sheet.bpm);

  return (
    <aside className="flex w-[260px] shrink-0 flex-col border-l border-[#26262E] bg-[#151519] text-[12px] select-none">
      {/* Inspector Header */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-[#22222A] px-3">
        <span className="text-[12px] font-semibold text-[#ECECF0]">
          {selectedNotes.length > 0 ? `音符属性 (${selectedNotes.length})` : "曲谱属性"}
        </span>
        {selectedNotes.length > 0 && (
          <button
            type="button"
            onClick={clearSelection}
            className="text-[11px] text-[#8A8A98] hover:text-[#ECECF0] cursor-pointer"
          >
            取消选择
          </button>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {selectedNotes.length > 0 ? (
          <>
            {/* Single-note precise property controls */}
            {single && (
              <section className="space-y-2.5">
                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] text-[#8A8A98]">光遇键位 / 音高</span>
                  <select
                    value={single.keyIdx}
                    onChange={(e) => {
                      const nextKey = parseInt(e.target.value, 10);
                      moveNotes([{ id: single.id, time: single.time, keyIdx: nextKey }]);
                      skyAudioEngine.triggerKeyNow(nextKey, single.layer);
                    }}
                    className="h-8 rounded-md border border-[#2A2A34] bg-[#111114] px-2 text-[11.5px] text-[#ECECF0] focus:border-[#5B9BF8] focus:outline-none"
                  >
                    {Array.from({ length: 15 }, (_, k) => (
                      <option key={k} value={k}>
                        {SKY_ABC_LABELS[k]} · 简谱 {SKY_JIANPU_LABELS[k]} ({skyKeyToNoteName(k, pitchLevel)})
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[10.5px] text-[#8A8A98]">时间 (ms)</span>
                    <input
                      type="number"
                      min={0}
                      step={10}
                      value={single.time}
                      onChange={(e) => {
                        const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                        moveNotes([{ id: single.id, time: val, keyIdx: single.keyIdx }]);
                      }}
                      className="h-7 rounded-md border border-[#2A2A34] bg-[#111114] px-2 font-mono text-[11px] tabular-nums text-[#ECECF0] focus:border-[#5B9BF8] focus:outline-none"
                    />
                  </label>

                  <div className="flex flex-col gap-1">
                    <span className="text-[10.5px] text-[#8A8A98]">小节 · 拍</span>
                    <div className="flex h-7 items-center rounded-md border border-[#22222A] bg-[#111114] px-2 font-mono text-[11px] tabular-nums text-[#9898A6]">
                      {Math.floor(single.time / beatMs / 4) + 1}.
                      {(((single.time / beatMs) % 4) + 1).toFixed(2)}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Layer Assignment (single or batch) */}
            <section className="space-y-1.5 border-t border-[#22222A] pt-3">
              <span className="text-[10.5px] text-[#8A8A98]">声部分配</span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => updateNotesLayer(selectedNoteIds, 1)}
                  className={`flex h-7 items-center justify-center gap-1.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                    single?.layer === 1
                      ? "border-[#5B9BF8]/60 bg-[#5B9BF8]/18 text-[#86B8FA]"
                      : "border-[#2A2A34] bg-[#1E1E24] text-[#D4D4DC] hover:bg-[#26262E]"
                  }`}
                >
                  <span className="h-2 w-2 rounded-full bg-[#5B9BF8]" />
                  L1 主旋律
                </button>
                <button
                  type="button"
                  onClick={() => updateNotesLayer(selectedNoteIds, 2)}
                  className={`flex h-7 items-center justify-center gap-1.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                    single?.layer === 2
                      ? "border-[#9B8AFB]/60 bg-[#9B8AFB]/18 text-[#B8ABFC]"
                      : "border-[#2A2A34] bg-[#1E1E24] text-[#D4D4DC] hover:bg-[#26262E]"
                  }`}
                >
                  <span className="h-2 w-2 rounded-full bg-[#9B8AFB]" />
                  L2 伴奏
                </button>
              </div>
            </section>

            {/* Pitch & Time Nudge (Ableton style) */}
            <section className="space-y-2 border-t border-[#22222A] pt-3">
              <span className="text-[10.5px] text-[#8A8A98]">音高与时间微调</span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => transposeNotes(selectedNoteIds, 1)}
                  className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-[#2A2A34] bg-[#1E1E24] text-[11px] text-[#D4D4DC] hover:bg-[#26262E] cursor-pointer"
                >
                  <ArrowUp className="h-3 w-3" /> 升高 1 键
                </button>
                <button
                  type="button"
                  onClick={() => transposeNotes(selectedNoteIds, -1)}
                  className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-[#2A2A34] bg-[#1E1E24] text-[11px] text-[#D4D4DC] hover:bg-[#26262E] cursor-pointer"
                >
                  <ArrowDown className="h-3 w-3" /> 降低 1 键
                </button>
                <button
                  type="button"
                  onClick={() => transposeNotes(selectedNoteIds, 7)}
                  className="h-7 rounded-md border border-[#2A2A34] bg-[#1E1E24] text-[11px] text-[#D4D4DC] hover:bg-[#26262E] cursor-pointer"
                >
                  +1 八度 (+7)
                </button>
                <button
                  type="button"
                  onClick={() => transposeNotes(selectedNoteIds, -7)}
                  className="h-7 rounded-md border border-[#2A2A34] bg-[#1E1E24] text-[11px] text-[#D4D4DC] hover:bg-[#26262E] cursor-pointer"
                >
                  -1 八度 (-7)
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => nudgeNotesTime(selectedNoteIds, -stepMs)}
                  className="h-7 rounded-md border border-[#2A2A34] bg-[#1E1E24] font-mono text-[11px] text-[#D4D4DC] hover:bg-[#26262E] cursor-pointer"
                >
                  ← -{stepMs}ms
                </button>
                <button
                  type="button"
                  onClick={() => nudgeNotesTime(selectedNoteIds, stepMs)}
                  className="h-7 rounded-md border border-[#2A2A34] bg-[#1E1E24] font-mono text-[11px] text-[#D4D4DC] hover:bg-[#26262E] cursor-pointer"
                >
                  +{stepMs}ms →
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const n = quantizeNotes(selectedNoteIds);
                    setToast(`所选音符已对齐网格（调整 ${n} 个）`);
                  }}
                  className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-[#2A2A34] bg-[#1E1E24] text-[11px] text-[#ECECF0] hover:bg-[#26262E] cursor-pointer"
                >
                  <Magnet className="h-3 w-3 text-[#5B9BF8]" />
                  量化所选
                </button>
                <button
                  type="button"
                  onClick={() => deleteNotes(selectedNoteIds)}
                  className="inline-flex h-7 items-center justify-center gap-1 rounded-md border border-[#E55353]/40 bg-[#E55353]/10 text-[11px] text-[#F3A5A5] hover:bg-[#E55353]/20 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  删除
                </button>
              </div>
            </section>
          </>
        ) : (
          <>
            {/* Sheet Metadata */}
            <section className="space-y-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-[10.5px] text-[#8A8A98]">曲名</span>
                <input
                  type="text"
                  value={sheet.name}
                  onChange={(e) => updateSheetMeta({ name: e.target.value })}
                  className="h-7 rounded-md border border-[#2A2A34] bg-[#111114] px-2 text-[11.5px] text-[#ECECF0] focus:border-[#5B9BF8] focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[10.5px] text-[#8A8A98]">作者 / 来源</span>
                <input
                  type="text"
                  value={sheet.author}
                  onChange={(e) => updateSheetMeta({ author: e.target.value })}
                  className="h-7 rounded-md border border-[#2A2A34] bg-[#111114] px-2 text-[11.5px] text-[#ECECF0] focus:border-[#5B9BF8] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] text-[#8A8A98]">BPM 速度</span>
                  <input
                    type="number"
                    min={30}
                    max={300}
                    value={sheet.bpm}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10);
                      if (Number.isFinite(v) && v >= 30 && v <= 300) {
                        updateSheetMeta({ bpm: v });
                      }
                    }}
                    className="h-7 rounded-md border border-[#2A2A34] bg-[#111114] px-2 font-mono text-[11.5px] tabular-nums text-[#ECECF0] focus:border-[#5B9BF8] focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] text-[#8A8A98]">乐谱原调</span>
                  <select
                    value={sheet.pitchLevel}
                    onChange={(e) => updateSheetMeta({ pitchLevel: parseInt(e.target.value, 10) })}
                    className="h-7 rounded-md border border-[#2A2A34] bg-[#111114] px-1.5 text-[11px] text-[#ECECF0] focus:border-[#5B9BF8] focus:outline-none"
                  >
                    {PITCH_LEVEL_LABELS_CN.map((label, idx) => (
                      <option key={idx} value={idx}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </section>

            {/* Statistics */}
            <section className="space-y-1.5 border-t border-[#22222A] pt-3">
              <span className="text-[10.5px] text-[#8A8A98]">曲谱统计</span>
              <div className="grid grid-cols-2 gap-1.5">
                <div className="rounded-md border border-[#22222A] bg-[#111114] px-2.5 py-1.5">
                  <div className="text-[10px] text-[#656572]">总音符</div>
                  <div className="mt-0.5 font-mono text-[13px] font-semibold tabular-nums text-[#ECECF0]">
                    {stats.total}
                  </div>
                </div>
                <div className="rounded-md border border-[#22222A] bg-[#111114] px-2.5 py-1.5">
                  <div className="text-[10px] text-[#656572]">总时长</div>
                  <div className="mt-0.5 font-mono text-[13px] font-semibold tabular-nums text-[#ECECF0]">
                    {formatTimeMs(sheet.durationMs, false)}
                  </div>
                </div>
                <div className="rounded-md border border-[#22222A] bg-[#111114] px-2.5 py-1.5">
                  <div className="text-[10px] text-[#5B9BF8]">L1 主旋律</div>
                  <div className="mt-0.5 font-mono text-[12px] tabular-nums text-[#D4D4DC]">
                    {stats.l1}
                  </div>
                </div>
                <div className="rounded-md border border-[#22222A] bg-[#111114] px-2.5 py-1.5">
                  <div className="text-[10px] text-[#9B8AFB]">L2 伴奏</div>
                  <div className="mt-0.5 font-mono text-[12px] tabular-nums text-[#D4D4DC]">
                    {stats.l2}
                  </div>
                </div>
              </div>
            </section>

            {/* Global Maintenance Tools */}
            <section className="space-y-2 border-t border-[#22222A] pt-3">
              <span className="text-[10.5px] text-[#8A8A98]">全局整理工具</span>

              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={5}
                    max={5000}
                    step={10}
                    value={globalShiftMs}
                    onChange={(e) => setGlobalShiftMs(Math.max(5, parseInt(e.target.value, 10) || 50))}
                    className="h-7 w-20 rounded-md border border-[#2A2A34] bg-[#111114] px-2 font-mono text-[11px] tabular-nums text-[#ECECF0]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      shiftAllNotesMs(-globalShiftMs);
                      setToast(`全曲时间提前 ${globalShiftMs}ms`);
                    }}
                    className="h-7 flex-1 rounded-md border border-[#2A2A34] bg-[#1E1E24] text-[11px] text-[#D4D4DC] hover:bg-[#26262E] cursor-pointer"
                  >
                    提前
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      shiftAllNotesMs(globalShiftMs);
                      setToast(`全曲时间延后 ${globalShiftMs}ms`);
                    }}
                    className="h-7 flex-1 rounded-md border border-[#2A2A34] bg-[#1E1E24] text-[11px] text-[#D4D4DC] hover:bg-[#26262E] cursor-pointer"
                  >
                    延后
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const removed = dedupeNotes(15);
                    setToast(removed > 0 ? `已清理 ${removed} 个同键重叠音符` : "未发现重叠音符");
                  }}
                  className="flex h-7 w-full items-center justify-center gap-1.5 rounded-md border border-[#2A2A34] bg-[#1E1E24] text-[11px] text-[#D4D4DC] hover:bg-[#26262E] cursor-pointer"
                >
                  <Sparkles className="h-3 w-3 text-[#9898A6]" />
                  <span>清理同键重叠音 (≤15ms)</span>
                </button>
              </div>
            </section>
          </>
        )}
      </div>

      {/* Editor Shortcut Hint Footer */}
      <div className="border-t border-[#22222A] px-3 py-2 text-[10px] leading-relaxed text-[#656572]">
        V 选择 · B 画笔 · E 橡皮 · Del 删除 · Ctrl+Z 撤销
      </div>
    </aside>
  );
};
