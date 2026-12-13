import { beforeEach, describe, expect, test } from "bun:test";
import { createEmptySheet } from "@/core/sheetParser";
import { useStudioStore } from "./studioStore";

describe("studioStore editor & workspace tabs", () => {
  beforeEach(() => {
    useStudioStore.getState().loadSheet(createEmptySheet("Unit Test", 120, 0), "test_sheet");
    useStudioStore.getState().setActiveTab("perform");
  });

  test("switches cleanly between perform and edit workspace tabs", () => {
    expect(useStudioStore.getState().activeTab).toBe("perform");
    useStudioStore.getState().setActiveTab("edit");
    expect(useStudioStore.getState().activeTab).toBe("edit");
  });

  test("adds, moves, transposes, quantizes, deletes notes with full Undo/Redo", () => {
    const store = useStudioStore.getState();

    // Add 2 notes (at 120 BPM, 1/16 step = 125ms)
    const id1 = store.addNote(132, 0, 1);
    const id2 = store.addNote(510, 4, 2);
    expect(useStudioStore.getState().sheet.notes.length).toBe(2);
    expect(useStudioStore.getState().isDirty).toBe(true);

    // Transpose first note up by 2 keys
    useStudioStore.getState().transposeNotes([id1], 2);
    expect(useStudioStore.getState().sheet.notes.find((n) => n.id === id1)?.keyIdx).toBe(2);

    // Quantize all notes to 1/16 grid (125ms)
    useStudioStore.getState().setEditorSnapDiv(4);
    const changed = useStudioStore.getState().quantizeNotes();
    expect(changed).toBe(2);
    expect(useStudioStore.getState().sheet.notes.map((n) => n.time)).toEqual([125, 500]);

    // Delete second note
    useStudioStore.getState().deleteNotes([id2]);
    expect(useStudioStore.getState().sheet.notes.length).toBe(1);

    // Undo deletion -> restores 2 notes
    expect(useStudioStore.getState().undo()).toBe(true);
    expect(useStudioStore.getState().sheet.notes.length).toBe(2);

    // Redo deletion -> back to 1 note
    expect(useStudioStore.getState().redo()).toBe(true);
    expect(useStudioStore.getState().sheet.notes.length).toBe(1);
  });

  test("dedupes overlapping notes on the same key cleanly", () => {
    const base = createEmptySheet("Dup Test", 120, 0);
    base.notes = [
      { id: "a", time: 500, keyIdx: 7, layer: 1 },
      { id: "b", time: 508, keyIdx: 7, layer: 1 },
      { id: "c", time: 508, keyIdx: 9, layer: 1 },
    ];
    useStudioStore.getState().loadSheet(base, "dup_test");

    const removed = useStudioStore.getState().dedupeNotes(15);
    expect(removed).toBe(1);
    expect(useStudioStore.getState().sheet.notes.length).toBe(2);
  });
});
