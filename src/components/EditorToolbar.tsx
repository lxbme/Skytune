import React from "react";
import {
  Download,
  Eraser,
  Magnet,
  Minus,
  MousePointer2,
  Pencil,
  Plus,
  Redo2,
  Save,
  Trash2,
  Undo2,
} from "lucide-react";
import { EditorSnapDiv, EditorTool, useStudioStore } from "@/store/studioStore";

interface EditorToolbarProps {
  onSaveToLibrary: () => void;
  onSaveSkytune: () => void;
  onExportJson: () => void;
  onExportTxt: () => void;
}

const SNAP_OPTIONS: Array<{ value: EditorSnapDiv; label: string }> = [
  { value: 1, label: "1/4 拍" },
  { value: 2, label: "1/8 拍" },
  { value: 4, label: "1/16 拍" },
  { value: 8, label: "1/32 拍" },
  { value: 0, label: "自由" },
];

/**
 * Compact 38px MIDI Editor Toolbar (Ableton Live 12 / Bitwig / Signal inspired):
 * Tools (Select / Draw / Erase) | Snap Grid | Active Layer | Undo/Redo/Quantize | Zoom | Export
 */
export const EditorToolbar: React.FC<EditorToolbarProps> = ({
  onSaveToLibrary,
  onSaveSkytune,
  onExportJson,
  onExportTxt,
}) => {
  const activeSheetId = useStudioStore((s) => s.activeSheetId);
  const isDirty = useStudioStore((s) => s.isDirty);
  const editorTool = useStudioStore((s) => s.editorTool);
  const editorSnapDiv = useStudioStore((s) => s.editorSnapDiv);
  const editorLayer = useStudioStore((s) => s.editorLayer);
  const editorFollowPlayhead = useStudioStore((s) => s.editorFollowPlayhead);
  const pxPerSec = useStudioStore((s) => s.pianoRollPxPerSec);
  const selectedNoteIds = useStudioStore((s) => s.selectedNoteIds);
  const undoCount = useStudioStore((s) => s.undoStack.length);
  const redoCount = useStudioStore((s) => s.redoStack.length);

  const setEditorTool = useStudioStore((s) => s.setEditorTool);
  const setEditorSnapDiv = useStudioStore((s) => s.setEditorSnapDiv);
  const setEditorLayer = useStudioStore((s) => s.setEditorLayer);
  const setEditorFollowPlayhead = useStudioStore((s) => s.setEditorFollowPlayhead);
  const setPianoRollPxPerSec = useStudioStore((s) => s.setPianoRollPxPerSec);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const deleteNotes = useStudioStore((s) => s.deleteNotes);
  const quantizeNotes = useStudioStore((s) => s.quantizeNotes);
  const setToast = useStudioStore((s) => s.setToast);

  const tools: Array<{ id: EditorTool; label: string; shortcut: string; icon: React.ReactNode }> = [
    { id: "select", label: "选择", shortcut: "V", icon: <MousePointer2 className="h-3.5 w-3.5" /> },
    { id: "draw", label: "画笔", shortcut: "B", icon: <Pencil className="h-3.5 w-3.5" /> },
    { id: "erase", label: "橡皮", shortcut: "E", icon: <Eraser className="h-3.5 w-3.5" /> },
  ];

  const handleQuantize = () => {
    const count = quantizeNotes(selectedNoteIds.length > 0 ? selectedNoteIds : undefined);
    setToast(
      selectedNoteIds.length > 0
        ? `已将所选音符对齐至网格（调整 ${count} 个）`
        : `已将全曲对齐至网格（调整 ${count} 个）`
    );
  };

  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[#26262E] bg-[#18181C] px-3 text-[11px] select-none">
      {/* Left: Tools + Snap + Layer + Undo/Redo */}
      <div className="flex items-center gap-2">
        {/* Tool Mode Switcher */}
        <div className="inline-flex rounded-md border border-[#26262E] bg-[#111114] p-0.5">
          {tools.map((t) => {
            const active = editorTool === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setEditorTool(t.id)}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-[#2A2A34] text-[#ECECF0]"
                    : "text-[#8A8A98] hover:text-[#D4D4DC]"
                }`}
                title={`${t.label}工具 (${t.shortcut})`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="h-4 w-px bg-[#26262E]" />

        {/* Snap Grid */}
        <label className="flex items-center gap-1.5 text-[#8A8A98]" title="节拍网格吸附精度">
          <Magnet className="h-3.5 w-3.5" />
          <select
            value={editorSnapDiv}
            onChange={(e) => setEditorSnapDiv(Number(e.target.value) as EditorSnapDiv)}
            className="h-6 rounded border border-[#2A2A34] bg-[#202026] px-1.5 text-[11px] text-[#ECECF0] focus:border-[#5B9BF8] focus:outline-none cursor-pointer"
          >
            {SNAP_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        {/* Active Drawing Layer */}
        <div
          className="inline-flex rounded-md border border-[#26262E] bg-[#111114] p-0.5"
          title="画笔新建音符的默认声部"
        >
          <button
            type="button"
            onClick={() => setEditorLayer(1)}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors cursor-pointer ${
              editorLayer === 1
                ? "bg-[#5B9BF8]/20 text-[#86B8FA]"
                : "text-[#7A7A88] hover:text-[#D4D4DC]"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#5B9BF8]" />
            L1
          </button>
          <button
            type="button"
            onClick={() => setEditorLayer(2)}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors cursor-pointer ${
              editorLayer === 2
                ? "bg-[#9B8AFB]/20 text-[#B8ABFC]"
                : "text-[#7A7A88] hover:text-[#D4D4DC]"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#9B8AFB]" />
            L2
          </button>
        </div>

        <div className="h-4 w-px bg-[#26262E]" />

        {/* Undo / Redo / Quantize / Delete */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => undo()}
            disabled={undoCount === 0}
            className="flex h-6 w-6 items-center justify-center rounded border border-[#2A2A34] bg-[#202026] text-[#D4D4DC] hover:bg-[#282830] disabled:opacity-35 cursor-pointer"
            title="撤销 (Ctrl+Z)"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => redo()}
            disabled={redoCount === 0}
            className="flex h-6 w-6 items-center justify-center rounded border border-[#2A2A34] bg-[#202026] text-[#D4D4DC] hover:bg-[#282830] disabled:opacity-35 cursor-pointer"
            title="重做 (Ctrl+Y)"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleQuantize}
            className="ml-1 h-6 rounded border border-[#2A2A34] bg-[#202026] px-2 text-[#D4D4DC] hover:bg-[#282830] cursor-pointer"
            title={selectedNoteIds.length > 0 ? "量化对齐所选音符" : "量化对齐全曲音符"}
          >
            量化
          </button>

          {selectedNoteIds.length > 0 && (
            <button
              type="button"
              onClick={() => deleteNotes(selectedNoteIds)}
              className="inline-flex h-6 items-center gap-1 rounded border border-[#E55353]/40 bg-[#E55353]/12 px-2 text-[#F3A5A5] hover:bg-[#E55353]/20 cursor-pointer"
              title="删除所选音符 (Delete)"
            >
              <Trash2 className="h-3 w-3" />
              <span>删除 ({selectedNoteIds.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Right: Follow + Horizontal Zoom + Export */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setEditorFollowPlayhead(!editorFollowPlayhead)}
          className={`hidden h-6 rounded border px-2 transition-colors lg:inline-flex lg:items-center cursor-pointer ${
            editorFollowPlayhead
              ? "border-[#373743] bg-[#24242D] text-[#ECECF0]"
              : "border-[#26262E] bg-[#141418] text-[#7A7A88] hover:text-[#D4D4DC]"
          }`}
          title="播放时自动跟随播放头滚动视图"
        >
          跟随播放头
        </button>

        {/* Zoom Controls */}
        <div className="flex items-center rounded border border-[#2A2A34] bg-[#141418]">
          <button
            type="button"
            onClick={() => setPianoRollPxPerSec(pxPerSec - 25)}
            className="flex h-6 w-6 items-center justify-center text-[#9898A6] hover:text-[#ECECF0] cursor-pointer"
            title="水平缩小"
          >
            <Minus className="h-3 w-3" />
          </button>
          <span className="w-12 text-center font-mono text-[10px] tabular-nums text-[#9898A6]">
            {pxPerSec}px/s
          </span>
          <button
            type="button"
            onClick={() => setPianoRollPxPerSec(pxPerSec + 25)}
            className="flex h-6 w-6 items-center justify-center text-[#9898A6] hover:text-[#ECECF0] cursor-pointer"
            title="水平放大"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>

        <div className="h-4 w-px bg-[#26262E]" />

        {/* Save to `sheets/` Library + Export Actions */}
        <button
          type="button"
          onClick={onSaveToLibrary}
          className={`inline-flex h-6 items-center gap-1 rounded border px-2 font-medium transition-colors cursor-pointer ${
            isDirty
              ? "border-[#5B9BF8]/60 bg-[#5B9BF8]/18 text-[#ECECF0] hover:bg-[#5B9BF8]/28"
              : "border-[#2A2A34] bg-[#202026] text-[#ECECF0] hover:bg-[#2A2A34]"
          }`}
          title={
            activeSheetId.startsWith("sheet:")
              ? "保存修改到 sheets 曲库 (Ctrl+S)"
              : "保存到 sheets 曲库 (.skytune) (Ctrl+S)"
          }
        >
          <Save className="h-3 w-3 text-[#5B9BF8]" />
          <span>{activeSheetId.startsWith("sheet:") ? "保存" : "存至曲库"}</span>
        </button>

        <button
          type="button"
          onClick={onSaveSkytune}
          className="inline-flex h-6 items-center gap-1 rounded border border-[#2A2A34] bg-[#202026] px-2 font-medium text-[#D4D4DC] hover:bg-[#2A2A34] cursor-pointer"
          title="另存为原生紧凑 .skytune 琴谱"
        >
          <Download className="h-3 w-3 text-[#9898A6]" />
          <span>.skytune</span>
        </button>

        <button
          type="button"
          onClick={onExportJson}
          className="hidden h-6 items-center gap-1 rounded border border-[#2A2A34] bg-[#202026] px-2 font-medium text-[#D4D4DC] hover:bg-[#2A2A34] lg:inline-flex cursor-pointer"
          title="导出兼容 Sky Studio UTF-8 JSON 琴谱"
        >
          <span>JSON</span>
        </button>

        <button
          type="button"
          onClick={onExportTxt}
          className="hidden h-6 items-center gap-1 rounded border border-[#2A2A34] bg-[#202026] px-2 font-medium text-[#D4D4DC] hover:bg-[#2A2A34] xl:inline-flex cursor-pointer"
          title="导出光遇移动版 Sky Studio UTF-16LE .txt"
        >
          <span>TXT</span>
        </button>
      </div>
    </div>
  );
};
