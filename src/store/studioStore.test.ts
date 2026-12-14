import { beforeEach, describe, expect, test } from "bun:test";
import { importSheetBytesToLibrary } from "@/bridge/platform";
import { createEmptySheet } from "@/core/sheetParser";
import { useStudioStore } from "./studioStore";

function installMemoryLocalStorage() {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => {
      mem.set(k, String(v));
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
    clear: () => {
      mem.clear();
    },
  };
  (globalThis as unknown as { window?: Record<string, unknown> }).window = {
    ...(globalThis as unknown as { window?: Record<string, unknown> }).window,
    localStorage: storage,
  };
  return storage;
}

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

describe("studioStore managed sheets library", () => {
  beforeEach(() => {
    installMemoryLocalStorage();
    useStudioStore.setState({ managedSheets: [], sheetsDir: null });
    useStudioStore.getState().loadSheet(createEmptySheet("Init", 120, 0), "builtin_canon");
  });

  test("imports, reorders, moves, renames, duplicates, and deletes managed sheets", async () => {
    const enc = new TextEncoder();
    const sheetA = JSON.stringify([
      { name: "First Song", bpm: 100, pitchLevel: 0, songNotes: [{ time: 0, key: "1Key0" }] },
    ]);
    const sheetB = JSON.stringify([
      { name: "Second Song", bpm: 120, pitchLevel: 2, songNotes: [{ time: 0, key: "1Key4" }] },
    ]);
    const sheetC = "---\nformat: skytune/1\ntitle: Third Song\nbpm: 90\nkey: F\n---\n| A1 B3 C1 - |\n";

    const rA = await importSheetBytesToLibrary("first.json", enc.encode(sheetA), sheetA);
    const rB = await importSheetBytesToLibrary("second.json", enc.encode(sheetB), sheetB);
    const rC = await importSheetBytesToLibrary("third.skytune", enc.encode(sheetC), sheetC);

    expect(rA.copied).toBe(true);
    expect(rB.copied).toBe(true);
    expect(rC.copied).toBe(true);

    // Re-importing identical file deduplicates cleanly
    const rADup = await importSheetBytesToLibrary("first.json", enc.encode(sheetA), sheetA);
    expect(rADup.copied).toBe(false);
    expect(rADup.alreadyInLibrary).toBe(true);

    await useStudioStore.getState().hydrateManagedSheets();
    expect(useStudioStore.getState().managedSheets.map((m) => m.fileName)).toEqual([
      "third.skytune",
      "second.json",
      "first.json",
    ]);

    // Move first.json to top
    await useStudioStore.getState().moveManagedSheet("first.json", "top");
    expect(useStudioStore.getState().managedSheets.map((m) => m.fileName)).toEqual([
      "first.json",
      "third.skytune",
      "second.json",
    ]);

    // Move first.json down one slot
    await useStudioStore.getState().moveManagedSheet("first.json", "down");
    expect(useStudioStore.getState().managedSheets.map((m) => m.fileName)).toEqual([
      "third.skytune",
      "first.json",
      "second.json",
    ]);

    // Load active sheet then rename it -> updates activeSheetId & sheet.name in-place
    const activeBefore = useStudioStore.getState().managedSheets[1];
    useStudioStore.getState().loadSheet(createEmptySheet("First Song", 100, 0), activeBefore.id);
    const renamed = await useStudioStore.getState().renameManagedSheet("first.json", "星光曲");
    expect(renamed?.displayName).toBe("星光曲");
    expect(renamed?.fileName).toBe("星光曲.json");
    expect(useStudioStore.getState().activeSheetId).toBe("sheet:星光曲.json");
    expect(useStudioStore.getState().sheet.name).toBe("星光曲");

    // Duplicate inserts right after original
    const copy = await useStudioStore.getState().duplicateManagedSheet("星光曲.json");
    expect(copy?.displayName).toBe("星光曲 (副本)");
    expect(useStudioStore.getState().managedSheets.map((m) => m.fileName)).toEqual([
      "third.skytune",
      "星光曲.json",
      "星光曲 (副本).json",
      "second.json",
    ]);

    // Deleting active sheet gracefully switches to neighbor sheet
    await useStudioStore.getState().deleteManagedSheet("星光曲.json");
    expect(useStudioStore.getState().managedSheets.map((m) => m.fileName)).toEqual([
      "third.skytune",
      "星光曲 (副本).json",
      "second.json",
    ]);
    expect(useStudioStore.getState().activeSheetId).toBe("sheet:星光曲 (副本).json");

    // Deleting remaining sheets eventually falls back to built-in Canon
    await useStudioStore.getState().deleteManagedSheet("星光曲 (副本).json");
    await useStudioStore.getState().deleteManagedSheet("second.json");
    await useStudioStore.getState().deleteManagedSheet("third.skytune");
    expect(useStudioStore.getState().managedSheets.length).toBe(0);
    expect(useStudioStore.getState().activeSheetId).toBe("builtin_canon");
  });
});
