import React, { useEffect } from "react";
import { EditorToolbar } from "@/components/EditorToolbar";
import { NoteInspector } from "@/components/NoteInspector";
import { PianoRollCanvas } from "@/components/PianoRollCanvas";
import { useStudioStore } from "@/store/studioStore";

interface EditWorkspaceProps {
  onSaveToLibrary: () => void;
  onSaveSkytune: () => void;
  onExportJson: () => void;
  onExportTxt: () => void;
}

/**
 * Tab 2 — Edit Workspace (Ableton Live 12 / MuseScore 4 / Bitwig inspired):
 * Top EditorToolbar + Center Interactive Piano Roll + Right Context-Sensitive Inspector.
 * Installs dedicated editor keyboard shortcuts while active.
 */
export const EditWorkspace: React.FC<EditWorkspaceProps> = ({
  onSaveToLibrary,
  onSaveSkytune,
  onExportJson,
  onExportTxt,
}) => {
  const setEditorTool = useStudioStore((s) => s.setEditorTool);
  const deleteNotes = useStudioStore((s) => s.deleteNotes);
  const transposeNotes = useStudioStore((s) => s.transposeNotes);
  const nudgeNotesTime = useStudioStore((s) => s.nudgeNotesTime);
  const selectAllNotes = useStudioStore((s) => s.selectAllNotes);
  const clearSelection = useStudioStore((s) => s.clearSelection);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      const state = useStudioStore.getState();

      // Undo / Redo / Select All / Save
      if (e.ctrlKey || e.metaKey) {
        const lower = e.key.toLowerCase();
        if (lower === "s") {
          e.preventDefault();
          onSaveToLibrary();
          return;
        }
        if (lower === "z" && !e.shiftKey) {
          e.preventDefault();
          undo();
          return;
        }
        if ((lower === "z" && e.shiftKey) || lower === "y") {
          e.preventDefault();
          redo();
          return;
        }
        if (lower === "a") {
          e.preventDefault();
          selectAllNotes();
          return;
        }
        return;
      }

      if (e.altKey) return;

      const lower = e.key.toLowerCase();
      if (lower === "v") {
        e.preventDefault();
        setEditorTool("select");
        return;
      }
      if (lower === "b") {
        e.preventDefault();
        setEditorTool("draw");
        return;
      }
      if (lower === "e") {
        e.preventDefault();
        setEditorTool("erase");
        return;
      }
      if (e.key === "Escape") {
        clearSelection();
        return;
      }

      const sel = state.selectedNoteIds;
      if (sel.length === 0) return;

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteNotes(sel);
        return;
      }
      if (e.code === "ArrowUp") {
        e.preventDefault();
        transposeNotes(sel, e.shiftKey ? 7 : 1);
        return;
      }
      if (e.code === "ArrowDown") {
        e.preventDefault();
        transposeNotes(sel, e.shiftKey ? -7 : -1);
        return;
      }
      if (e.code === "ArrowLeft" || e.code === "ArrowRight") {
        e.preventDefault();
        const div = state.editorSnapDiv === 0 ? 4 : state.editorSnapDiv;
        const stepMs = Math.round(60000 / Math.max(30, state.sheet.bpm) / div);
        nudgeNotesTime(sel, e.code === "ArrowRight" ? stepMs : -stepMs);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    onSaveToLibrary,
    setEditorTool,
    deleteNotes,
    transposeNotes,
    nudgeNotesTime,
    selectAllNotes,
    clearSelection,
    undo,
    redo,
  ]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <EditorToolbar
        onSaveToLibrary={onSaveToLibrary}
        onSaveSkytune={onSaveSkytune}
        onExportJson={onExportJson}
        onExportTxt={onExportTxt}
      />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="min-w-0 flex-1 overflow-hidden">
          <PianoRollCanvas />
        </div>
        <NoteInspector />
      </div>
    </div>
  );
};
