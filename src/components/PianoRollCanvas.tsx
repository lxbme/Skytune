import React, { useCallback, useEffect, useRef, useState } from "react";
import { skyAudioEngine } from "@/audio/audioEngine";
import { SheetNote } from "@/core/sheetParser";
import {
  formatTimeMs,
  getKeyLabel,
  isTonicKey,
  SKY_ABC_LABELS,
  skyKeyToNoteName,
} from "@/core/skyTheory";
import { useStudioStore } from "@/store/studioStore";

const LABEL_COL_W = 72;
const RULER_H = 28;
const SCROLLBAR_H = 12;

interface DragNotesState {
  mode: "move";
  anchorNoteId: string;
  startMouseX: number;
  startMouseY: number;
  originNotes: Array<{ id: string; time: number; keyIdx: number }>;
  deltaMs: number;
  deltaKey: number;
  lastAuditionKey: number;
}

interface MarqueeState {
  mode: "marquee";
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  additive: boolean;
  baseSelection: string[];
}

interface RulerScrubState {
  mode: "scrub";
}

interface EraseSweepState {
  mode: "erase";
  erasedIds: Set<string>;
}

type InteractionState = DragNotesState | MarqueeState | RulerScrubState | EraseSweepState | null;

/**
 * Full Interactive 15-Key MIDI / Sky Piano Roll Editor (Ableton Live 12 / Bitwig inspired).
 * - Matte flat grid, crisp snap subdivisions, zero neon glow
 * - Supports Select + Marquee + Drag-Move (time & pitch with audition), Draw (with ghost preview), Erase sweep
 * - Right-click quick delete, double-click quick draw, Ruler click/drag seek, free horizontal scroll + Ctrl+Wheel zoom
 */
export const PianoRollCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const viewStartMsRef = useRef<number>(0);
  const interactionRef = useRef<InteractionState>(null);
  const hoverCellRef = useRef<{ timeMs: number; keyIdx: number } | null>(null);
  const [scrollRatio, setScrollRatio] = useState(0);

  const sheet = useStudioStore((s) => s.sheet);
  const pitchLevel = useStudioStore((s) => s.pitchLevel);
  const notationMode = useStudioStore((s) => s.notationMode);
  const pxPerSec = useStudioStore((s) => s.pianoRollPxPerSec);
  const isPlaying = useStudioStore((s) => s.isPlaying);
  const layer1Enabled = useStudioStore((s) => s.layer1Enabled);
  const layer2Enabled = useStudioStore((s) => s.layer2Enabled);
  const loopStartMs = useStudioStore((s) => s.loopStartMs);
  const loopEndMs = useStudioStore((s) => s.loopEndMs);
  const editorTool = useStudioStore((s) => s.editorTool);
  const editorSnapDiv = useStudioStore((s) => s.editorSnapDiv);
  const editorLayer = useStudioStore((s) => s.editorLayer);
  const editorFollowPlayhead = useStudioStore((s) => s.editorFollowPlayhead);
  const selectedNoteIds = useStudioStore((s) => s.selectedNoteIds);
  const hoveredNote = useStudioStore((s) => s.hoveredNote);

  const setHoveredNote = useStudioStore((s) => s.setHoveredNote);
  const setSelectedNoteIds = useStudioStore((s) => s.setSelectedNoteIds);
  const setPianoRollPxPerSec = useStudioStore((s) => s.setPianoRollPxPerSec);
  const addNote = useStudioStore((s) => s.addNote);
  const deleteNotes = useStudioStore((s) => s.deleteNotes);
  const moveNotes = useStudioStore((s) => s.moveNotes);
  const seek = useStudioStore((s) => s.seek);

  const snapMs = useCallback(
    (rawMs: number): number => {
      const clamped = Math.max(0, rawMs);
      if (editorSnapDiv === 0) return Math.round(clamped);
      const stepMs = 60000 / Math.max(30, sheet.bpm) / editorSnapDiv;
      return Math.max(0, Math.round(Math.round(clamped / stepMs) * stepMs));
    },
    [editorSnapDiv, sheet.bpm]
  );

  // Reset horizontal scroll when loading a new sheet
  useEffect(() => {
    viewStartMsRef.current = 0;
    setScrollRatio(0);
  }, [sheet.name, sheet.sourcePath]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let rafId = 0;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = container.getBoundingClientRect();
      const width = Math.max(360, Math.floor(rect.width));
      const height = Math.max(220, Math.floor(rect.height));

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const curMs = skyAudioEngine.getCurrentTimeMs();
      const gridW = width - LABEL_COL_W;
      const gridH = height - RULER_H - SCROLLBAR_H;
      const rowH = gridH / 15;
      const pxPerMs = pxPerSec / 1000;
      const visibleSpanMs = gridW / pxPerMs;
      const maxScrollMs = Math.max(0, sheet.durationMs + 4000 - visibleSpanMs);

      // Smooth follow only when playing & enabled
      if (isPlaying && editorFollowPlayhead) {
        const curStart = viewStartMsRef.current;
        const leftBound = curStart + visibleSpanMs * 0.15;
        const rightBound = curStart + visibleSpanMs * 0.82;
        if (curMs > rightBound || curMs < leftBound) {
          viewStartMsRef.current = Math.max(0, Math.min(maxScrollMs, curMs - visibleSpanMs * 0.2));
        }
      } else {
        viewStartMsRef.current = Math.max(0, Math.min(maxScrollMs, viewStartMsRef.current));
      }

      const viewStartMs = viewStartMsRef.current;
      const viewEndMs = viewStartMs + visibleSpanMs;

      // 1. Matte background
      ctx.fillStyle = "#111114";
      ctx.fillRect(0, 0, width, height);

      // 2. 15 Horizontal pitch rows (row 0 top = C5/keyIdx 14, row 14 bottom = A1/keyIdx 0)
      for (let row = 0; row < 15; row++) {
        const keyIdx = 14 - row;
        const y = RULER_H + row * rowH;

        if (isTonicKey(keyIdx)) {
          ctx.fillStyle = "rgba(212, 154, 58, 0.045)";
        } else {
          ctx.fillStyle = row % 2 === 0 ? "#131318" : "#16161C";
        }
        ctx.fillRect(LABEL_COL_W, y, gridW, rowH);

        // Group boundary lines between C/B (keyIdx 10) and B/A (keyIdx 5)
        const isGroupBorder = keyIdx === 5 || keyIdx === 10;
        ctx.strokeStyle = isGroupBorder ? "#2D2D39" : "#1D1D25";
        ctx.lineWidth = isGroupBorder ? 1.2 : 1;
        ctx.beginPath();
        ctx.moveTo(LABEL_COL_W, y + rowH);
        ctx.lineTo(width, y + rowH);
        ctx.stroke();
      }

      // 3. Vertical beat, bar & snap subdivision gridlines
      const beatMs = 60000 / Math.max(30, sheet.bpm);
      const subDiv = editorSnapDiv === 0 ? 1 : editorSnapDiv;
      const stepMs = beatMs / subDiv;
      const stepPx = stepMs * pxPerMs;
      const drawSubSteps = subDiv > 1 && stepPx >= 11;

      const firstStep = Math.max(0, Math.floor(viewStartMs / stepMs));
      const lastStep = Math.ceil(viewEndMs / stepMs);

      for (let s = firstStep; s <= lastStep; s++) {
        const isBeat = s % subDiv === 0;
        if (!isBeat && !drawSubSteps) continue;
        const beatIdx = Math.floor(s / subDiv);
        const isBar = isBeat && beatIdx % 4 === 0;
        const tMs = s * stepMs;
        const x = LABEL_COL_W + (tMs - viewStartMs) * pxPerMs;
        if (x < LABEL_COL_W - 1 || x > width + 1) continue;

        ctx.strokeStyle = isBar ? "#2E2E3A" : isBeat ? "#202029" : "#18181F";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, RULER_H);
        ctx.lineTo(x, RULER_H + gridH);
        ctx.stroke();
      }

      // 4. Loop region wash
      if (loopStartMs !== null && loopEndMs !== null && loopEndMs > loopStartMs) {
        const x1 = Math.max(LABEL_COL_W, LABEL_COL_W + (loopStartMs - viewStartMs) * pxPerMs);
        const x2 = Math.min(width, LABEL_COL_W + (loopEndMs - viewStartMs) * pxPerMs);
        if (x2 > x1) {
          ctx.fillStyle = "rgba(91, 155, 248, 0.07)";
          ctx.fillRect(x1, RULER_H, x2 - x1, gridH);
        }
      }

      // 5. Ghost Draw Preview when using Draw tool
      const hoverCell = hoverCellRef.current;
      if (editorTool === "draw" && hoverCell && !interactionRef.current) {
        const gx = LABEL_COL_W + (hoverCell.timeMs - viewStartMs) * pxPerMs;
        const grow = 14 - hoverCell.keyIdx;
        const gy = RULER_H + grow * rowH + 2;
        const gw = Math.max(14, Math.min(40, (beatMs / Math.max(1, subDiv)) * pxPerMs * 0.85));
        const gh = Math.max(8, rowH - 4);
        if (gx >= LABEL_COL_W && gx <= width) {
          ctx.fillStyle =
            editorLayer === 1 ? "rgba(91, 155, 248, 0.28)" : "rgba(155, 138, 251, 0.28)";
          ctx.strokeStyle = editorLayer === 1 ? "#5B9BF8" : "#9B8AFB";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(gx, gy, gw, gh, 3);
          ctx.fill();
          ctx.stroke();
        }
      }

      // 6. Render Notes (flat matte blocks, crisp white selection outline, live drag preview)
      const selectedSet = new Set(selectedNoteIds);
      const activeDrag =
        interactionRef.current?.mode === "move" ? interactionRef.current : null;
      const dragOriginMap = activeDrag
        ? new Map(activeDrag.originNotes.map((o) => [o.id, o]))
        : null;

      const notes = sheet.notes;
      const minVis = viewStartMs - 1000;
      const maxVis = viewEndMs + 1000;

      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        if (n.layer === 1 && !layer1Enabled) continue;
        if (n.layer >= 2 && !layer2Enabled) continue;

        let drawTime = n.time;
        let drawKey = n.keyIdx;
        if (activeDrag && dragOriginMap?.has(n.id)) {
          const orig = dragOriginMap.get(n.id)!;
          drawTime = Math.max(0, orig.time + activeDrag.deltaMs);
          drawKey = Math.max(0, Math.min(14, orig.keyIdx + activeDrag.deltaKey));
        }

        if (drawTime > maxVis || drawTime + 500 < minVis) continue;

        const row = 14 - drawKey;
        const x = LABEL_COL_W + (drawTime - viewStartMs) * pxPerMs;
        const y = RULER_H + row * rowH + 2;
        const noteW = Math.max(14, Math.min(44, (beatMs * 0.45) * pxPerMs));
        const noteH = Math.max(8, rowH - 4);
        if (x + noteW < LABEL_COL_W || x > width) continue;

        const isSelected = selectedSet.has(n.id);
        const isHovered = hoveredNote?.id === n.id;
        const isStriking = isPlaying && Math.abs(drawTime - curMs) <= 75;
        const isMel = n.layer === 1;

        const clampedX = Math.max(LABEL_COL_W, x);
        const clippedW = Math.max(4, noteW - (clampedX - x));

        if (isStriking) {
          ctx.fillStyle = "#ECECF0";
        } else if (isMel) {
          ctx.fillStyle = "#5B9BF8";
        } else {
          ctx.fillStyle = "#9B8AFB";
        }

        ctx.beginPath();
        ctx.roundRect(clampedX, y, clippedW, noteH, 3);
        ctx.fill();

        // Subtle left attack bar (tonic uses ochre, otherwise lighter edge)
        ctx.fillStyle = isTonicKey(drawKey)
          ? "#D49A3A"
          : isMel
            ? "#8CC0FF"
            : "#C4B8FD";
        ctx.fillRect(clampedX, y + 1, Math.min(3, clippedW), noteH - 2);

        // Crisp label inside block if large enough
        if (clippedW >= 24 && noteH >= 13) {
          ctx.fillStyle = "#111114";
          ctx.font = "600 9.5px -apple-system, sans-serif";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(getKeyLabel(drawKey, notationMode), clampedX + 5, y + noteH / 2 + 0.5);
        }

        if (isSelected) {
          ctx.strokeStyle = "#FFFFFF";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(clampedX + 0.5, y + 0.5, clippedW - 1, noteH - 1, 3);
          ctx.stroke();
        } else if (isHovered) {
          ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(clampedX + 0.5, y + 0.5, clippedW - 1, noteH - 1, 3);
          ctx.stroke();
        }
      }

      // 7. Marquee selection box
      if (interactionRef.current?.mode === "marquee") {
        const m = interactionRef.current;
        const mx = Math.min(m.startX, m.curX);
        const my = Math.min(m.startY, m.curY);
        const mw = Math.abs(m.curX - m.startX);
        const mh = Math.abs(m.curY - m.startY);
        ctx.fillStyle = "rgba(91, 155, 248, 0.14)";
        ctx.fillRect(mx, my, mw, mh);
        ctx.strokeStyle = "#5B9BF8";
        ctx.lineWidth = 1;
        ctx.strokeRect(mx + 0.5, my + 0.5, mw, mh);
      }

      // 8. Top Bar/Beat Ruler
      ctx.fillStyle = "#18181C";
      ctx.fillRect(0, 0, width, RULER_H);
      ctx.strokeStyle = "#26262E";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, RULER_H - 0.5);
      ctx.lineTo(width, RULER_H - 0.5);
      ctx.stroke();

      // Loop top bar in ruler
      if (loopStartMs !== null && loopEndMs !== null && loopEndMs > loopStartMs) {
        const x1 = Math.max(LABEL_COL_W, LABEL_COL_W + (loopStartMs - viewStartMs) * pxPerMs);
        const x2 = Math.min(width, LABEL_COL_W + (loopEndMs - viewStartMs) * pxPerMs);
        if (x2 > x1) {
          ctx.fillStyle = "#5B9BF8";
          ctx.fillRect(x1, 0, x2 - x1, 3);
        }
      }

      const firstBeat = Math.max(0, Math.floor(viewStartMs / beatMs));
      const lastBeat = Math.ceil(viewEndMs / beatMs);
      for (let b = firstBeat; b <= lastBeat; b++) {
        const tMs = b * beatMs;
        const x = LABEL_COL_W + (tMs - viewStartMs) * pxPerMs;
        if (x < LABEL_COL_W || x > width) continue;
        const isBar = b % 4 === 0;
        ctx.strokeStyle = isBar ? "#4A4A5A" : "#2B2B36";
        ctx.beginPath();
        ctx.moveTo(x, isBar ? 8 : 19);
        ctx.lineTo(x, RULER_H);
        ctx.stroke();

        if (isBar) {
          ctx.fillStyle = "#9898A6";
          ctx.font = "600 10px ui-monospace, SFMono-Regular, monospace";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(`${Math.floor(b / 4) + 1}`, x + 4, 14);
        }
      }

      // 9. Playhead hairline
      const playX = LABEL_COL_W + (curMs - viewStartMs) * pxPerMs;
      if (playX >= LABEL_COL_W && playX <= width) {
        ctx.strokeStyle = "#ECECF0";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(playX, 0);
        ctx.lineTo(playX, RULER_H + gridH);
        ctx.stroke();

        ctx.fillStyle = "#ECECF0";
        ctx.beginPath();
        ctx.moveTo(playX - 4.5, 0);
        ctx.lineTo(playX + 4.5, 0);
        ctx.lineTo(playX, 7);
        ctx.closePath();
        ctx.fill();
      }

      // 10. Left Pitch Key Header Rail
      ctx.fillStyle = "#151519";
      ctx.fillRect(0, RULER_H, LABEL_COL_W, gridH);
      ctx.strokeStyle = "#26262E";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(LABEL_COL_W - 0.5, 0);
      ctx.lineTo(LABEL_COL_W - 0.5, RULER_H + gridH);
      ctx.stroke();

      for (let row = 0; row < 15; row++) {
        const keyIdx = 14 - row;
        const y = RULER_H + row * rowH;
        const root = isTonicKey(keyIdx);

        if (root) {
          ctx.fillStyle = "#D49A3A";
          ctx.fillRect(0, y + 1, 2.5, rowH - 2);
        }

        // Row bottom separator inside rail
        ctx.strokeStyle = keyIdx === 5 || keyIdx === 10 ? "#2D2D39" : "#1E1E26";
        ctx.beginPath();
        ctx.moveTo(0, y + rowH);
        ctx.lineTo(LABEL_COL_W, y + rowH);
        ctx.stroke();

        // Primary notation label + secondary pitch name
        ctx.fillStyle = root ? "#E6C386" : "#D4D4DC";
        ctx.font = root
          ? "600 11px -apple-system, sans-serif"
          : "500 10.5px -apple-system, sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(getKeyLabel(keyIdx, notationMode), 8, y + rowH / 2);

        ctx.fillStyle = "#656572";
        ctx.font = "10px ui-monospace, SFMono-Regular, monospace";
        ctx.textAlign = "right";
        ctx.fillText(skyKeyToNoteName(keyIdx, pitchLevel), LABEL_COL_W - 7, y + rowH / 2);
      }

      // Corner header cell
      ctx.fillStyle = "#18181C";
      ctx.fillRect(0, 0, LABEL_COL_W - 1, RULER_H - 1);
      ctx.fillStyle = "#656572";
      ctx.font = "600 9.5px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("15 KEYS", LABEL_COL_W / 2, RULER_H / 2);

      // 11. Bottom Horizontal Scroll Track
      const sbY = RULER_H + gridH;
      ctx.fillStyle = "#141418";
      ctx.fillRect(0, sbY, width, SCROLLBAR_H);
      ctx.strokeStyle = "#24242C";
      ctx.beginPath();
      ctx.moveTo(0, sbY + 0.5);
      ctx.lineTo(width, sbY + 0.5);
      ctx.stroke();

      const totalTimelineMs = Math.max(visibleSpanMs, sheet.durationMs + 4000);
      const thumbRatio = Math.min(1, visibleSpanMs / totalTimelineMs);
      const thumbW = Math.max(32, gridW * thumbRatio);
      const thumbMaxTravel = Math.max(1, gridW - thumbW);
      const ratio = maxScrollMs > 0 ? viewStartMs / maxScrollMs : 0;
      const thumbX = LABEL_COL_W + ratio * thumbMaxTravel;

      ctx.fillStyle = "#2E2E3A";
      ctx.beginPath();
      ctx.roundRect(thumbX, sbY + 2, thumbW, SCROLLBAR_H - 4, 3);
      ctx.fill();

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    sheet,
    pitchLevel,
    notationMode,
    pxPerSec,
    isPlaying,
    layer1Enabled,
    layer2Enabled,
    loopStartMs,
    loopEndMs,
    editorTool,
    editorSnapDiv,
    editorLayer,
    editorFollowPlayhead,
    selectedNoteIds,
    hoveredNote,
    scrollRatio,
  ]);

  const coordsToGrid = (clientX: number, clientY: number, rect: DOMRect) => {
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const gridH = rect.height - RULER_H - SCROLLBAR_H;
    const rowH = gridH / 15;
    const row = Math.max(0, Math.min(14, Math.floor((y - RULER_H) / rowH)));
    const keyIdx = 14 - row;
    const pxPerMs = pxPerSec / 1000;
    const rawTimeMs = Math.max(0, viewStartMsRef.current + (x - LABEL_COL_W) / pxPerMs);
    return { x, y, gridH, rowH, row, keyIdx, rawTimeMs, pxPerMs };
  };

  const findNoteAt = (clientX: number, clientY: number, rect: DOMRect): SheetNote | null => {
    const { x, y, gridH, keyIdx, rawTimeMs, pxPerMs } = coordsToGrid(clientX, clientY, rect);
    if (x < LABEL_COL_W || y < RULER_H || y > RULER_H + gridH) return null;

    const beatMs = 60000 / Math.max(30, sheet.bpm);
    const noteW = Math.max(14, Math.min(44, beatMs * 0.45 * pxPerMs));
    const hitWindowMs = noteW / pxPerMs;

    for (let i = sheet.notes.length - 1; i >= 0; i--) {
      const n = sheet.notes[i];
      if (n.layer === 1 && !layer1Enabled) continue;
      if (n.layer >= 2 && !layer2Enabled) continue;
      if (n.keyIdx === keyIdx && rawTimeMs >= n.time - 15 && rawTimeMs <= n.time + hitWindowMs + 15) {
        return n;
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const { x, y, gridH, keyIdx, rawTimeMs } = coordsToGrid(e.clientX, e.clientY, rect);

    // Right click: quick delete note (standard DAW shortcut)
    if (e.button === 2) {
      const hit = findNoteAt(e.clientX, e.clientY, rect);
      if (hit) deleteNotes([hit.id]);
      return;
    }

    if (e.button !== 0) return;

    // 1. Clicked bottom horizontal scrollbar track
    if (y >= RULER_H + gridH && x >= LABEL_COL_W) {
      const gridW = rect.width - LABEL_COL_W;
      const pxPerMs = pxPerSec / 1000;
      const visibleSpanMs = gridW / pxPerMs;
      const maxScrollMs = Math.max(0, sheet.durationMs + 4000 - visibleSpanMs);
      const ratio = Math.max(0, Math.min(1, (x - LABEL_COL_W) / gridW));
      viewStartMsRef.current = ratio * maxScrollMs;
      setScrollRatio(ratio);
      return;
    }

    // 2. Clicked top time ruler -> scrub playhead
    if (y < RULER_H && x >= LABEL_COL_W) {
      canvas.setPointerCapture(e.pointerId);
      interactionRef.current = { mode: "scrub" };
      seek(rawTimeMs);
      return;
    }

    // 3. Clicked left pitch key rail -> audition key
    if (x < LABEL_COL_W && y >= RULER_H && y < RULER_H + gridH) {
      skyAudioEngine.triggerKeyNow(keyIdx, editorLayer);
      return;
    }

    if (x < LABEL_COL_W || y < RULER_H || y >= RULER_H + gridH) return;

    const hit = findNoteAt(e.clientX, e.clientY, rect);

    // 4. Erase Tool
    if (editorTool === "erase") {
      canvas.setPointerCapture(e.pointerId);
      const erasedIds = new Set<string>();
      if (hit) {
        erasedIds.add(hit.id);
        deleteNotes([hit.id]);
      }
      interactionRef.current = { mode: "erase", erasedIds };
      return;
    }

    // 5. Draw Tool
    if (editorTool === "draw") {
      if (hit) {
        // Clicking existing note in Draw mode selects & drags it smoothly
        setSelectedNoteIds([hit.id]);
        skyAudioEngine.triggerKeyNow(hit.keyIdx, hit.layer);
        canvas.setPointerCapture(e.pointerId);
        interactionRef.current = {
          mode: "move",
          anchorNoteId: hit.id,
          startMouseX: e.clientX,
          startMouseY: e.clientY,
          originNotes: [{ id: hit.id, time: hit.time, keyIdx: hit.keyIdx }],
          deltaMs: 0,
          deltaKey: 0,
          lastAuditionKey: hit.keyIdx,
        };
      } else {
        const snapped = snapMs(rawTimeMs);
        addNote(snapped, keyIdx, editorLayer);
        skyAudioEngine.triggerKeyNow(keyIdx, editorLayer);
      }
      return;
    }

    // 6. Select Tool
    canvas.setPointerCapture(e.pointerId);
    if (hit) {
      let nextSelection: string[];
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        if (selectedNoteIds.includes(hit.id)) {
          nextSelection = selectedNoteIds.filter((id) => id !== hit.id);
        } else {
          nextSelection = [...selectedNoteIds, hit.id];
        }
      } else if (selectedNoteIds.includes(hit.id)) {
        nextSelection = selectedNoteIds;
      } else {
        nextSelection = [hit.id];
      }

      setSelectedNoteIds(nextSelection);
      skyAudioEngine.triggerKeyNow(hit.keyIdx, hit.layer);

      const selSet = new Set(nextSelection);
      const originNotes = sheet.notes
        .filter((n) => selSet.has(n.id))
        .map((n) => ({ id: n.id, time: n.time, keyIdx: n.keyIdx }));

      interactionRef.current = {
        mode: "move",
        anchorNoteId: hit.id,
        startMouseX: e.clientX,
        startMouseY: e.clientY,
        originNotes,
        deltaMs: 0,
        deltaKey: 0,
        lastAuditionKey: hit.keyIdx,
      };
    } else {
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      if (!additive) setSelectedNoteIds([]);
      interactionRef.current = {
        mode: "marquee",
        startX: x,
        startY: y,
        curX: x,
        curY: y,
        additive,
        baseSelection: additive ? selectedNoteIds : [],
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const { x, y, gridH, rowH, keyIdx, rawTimeMs, pxPerMs } = coordsToGrid(
      e.clientX,
      e.clientY,
      rect
    );

    const inter = interactionRef.current;

    if (!inter) {
      if (x >= LABEL_COL_W && y >= RULER_H && y < RULER_H + gridH) {
        hoverCellRef.current = { timeMs: snapMs(rawTimeMs), keyIdx };
      } else {
        hoverCellRef.current = null;
      }
      const found = findNoteAt(e.clientX, e.clientY, rect);
      if (found?.id !== hoveredNote?.id) {
        setHoveredNote(found);
      }
      return;
    }

    if (inter.mode === "scrub") {
      seek(rawTimeMs);
      return;
    }

    if (inter.mode === "erase") {
      const hit = findNoteAt(e.clientX, e.clientY, rect);
      if (hit && !inter.erasedIds.has(hit.id)) {
        inter.erasedIds.add(hit.id);
        deleteNotes([hit.id]);
      }
      return;
    }

    if (inter.mode === "move") {
      const rawDeltaMs = (e.clientX - inter.startMouseX) / pxPerMs;
      const anchorOrig = inter.originNotes.find((o) => o.id === inter.anchorNoteId);
      let deltaMs = Math.round(rawDeltaMs);
      if (anchorOrig && editorSnapDiv > 0 && !e.altKey) {
        deltaMs = snapMs(anchorOrig.time + rawDeltaMs) - anchorOrig.time;
      }
      const deltaKey = -Math.round((e.clientY - inter.startMouseY) / rowH);
      inter.deltaMs = deltaMs;
      inter.deltaKey = deltaKey;

      if (anchorOrig) {
        const previewKey = Math.max(0, Math.min(14, anchorOrig.keyIdx + deltaKey));
        if (previewKey !== inter.lastAuditionKey) {
          inter.lastAuditionKey = previewKey;
          skyAudioEngine.triggerKeyNow(previewKey, 1);
        }
      }
      return;
    }

    if (inter.mode === "marquee") {
      inter.curX = Math.max(LABEL_COL_W, Math.min(rect.width, x));
      inter.curY = Math.max(RULER_H, Math.min(RULER_H + gridH, y));

      const x1 = Math.min(inter.startX, inter.curX);
      const x2 = Math.max(inter.startX, inter.curX);
      const y1 = Math.min(inter.startY, inter.curY);
      const y2 = Math.max(inter.startY, inter.curY);

      const t1 = viewStartMsRef.current + (x1 - LABEL_COL_W) / pxPerMs;
      const t2 = viewStartMsRef.current + (x2 - LABEL_COL_W) / pxPerMs;
      const beatMs = 60000 / Math.max(30, sheet.bpm);
      const noteSpanMs = Math.max(14, Math.min(44, beatMs * 0.45 * pxPerMs)) / pxPerMs;

      const inBox: string[] = [];
      for (const n of sheet.notes) {
        if (n.layer === 1 && !layer1Enabled) continue;
        if (n.layer >= 2 && !layer2Enabled) continue;
        const nRow = 14 - n.keyIdx;
        const ny1 = RULER_H + nRow * rowH + 2;
        const ny2 = ny1 + Math.max(8, rowH - 4);
        if (n.time + noteSpanMs >= t1 && n.time <= t2 && ny2 >= y1 && ny1 <= y2) {
          inBox.push(n.id);
        }
      }

      if (inter.additive) {
        setSelectedNoteIds(Array.from(new Set([...inter.baseSelection, ...inBox])));
      } else {
        setSelectedNoteIds(inBox);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const inter = interactionRef.current;
    if (!inter) return;

    if (inter.mode === "move" && (inter.deltaMs !== 0 || inter.deltaKey !== 0)) {
      moveNotes(
        inter.originNotes.map((orig) => ({
          id: orig.id,
          time: Math.max(0, orig.time + inter.deltaMs),
          keyIdx: Math.max(0, Math.min(14, orig.keyIdx + inter.deltaKey)),
        }))
      );
    }

    interactionRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if not captured
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (editorTool !== "select") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const { x, y, gridH, keyIdx, rawTimeMs } = coordsToGrid(e.clientX, e.clientY, rect);
    if (x < LABEL_COL_W || y < RULER_H || y >= RULER_H + gridH) return;
    const hit = findNoteAt(e.clientX, e.clientY, rect);
    if (!hit) {
      addNote(snapMs(rawTimeMs), keyIdx, editorLayer);
      skyAudioEngine.triggerKeyNow(keyIdx, editorLayer);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const gridW = rect.width - LABEL_COL_W;

    if (e.ctrlKey) {
      const oldPxPerMs = pxPerSec / 1000;
      const mouseX = Math.max(0, e.clientX - rect.left - LABEL_COL_W);
      const anchorMs = viewStartMsRef.current + mouseX / oldPxPerMs;
      const nextPxPerSec = Math.max(45, Math.min(420, Math.round(pxPerSec - Math.sign(e.deltaY) * 20)));
      setPianoRollPxPerSec(nextPxPerSec);
      const newPxPerMs = nextPxPerSec / 1000;
      viewStartMsRef.current = Math.max(0, anchorMs - mouseX / newPxPerMs);
    } else {
      // Horizontal timeline scroll (supports both trackpad horizontal deltaX and mouse wheel deltaY)
      const deltaPx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const pxPerMs = pxPerSec / 1000;
      const visibleSpanMs = gridW / pxPerMs;
      const maxScrollMs = Math.max(0, sheet.durationMs + 4000 - visibleSpanMs);
      viewStartMsRef.current = Math.max(
        0,
        Math.min(maxScrollMs, viewStartMsRef.current + (deltaPx * 1.4) / pxPerMs)
      );
      setScrollRatio(maxScrollMs > 0 ? viewStartMsRef.current / maxScrollMs : 0);
    }
  };

  const cursorCls =
    editorTool === "draw"
      ? "cursor-crosshair"
      : editorTool === "erase"
        ? "cursor-cell"
        : "cursor-default";

  return (
    <div ref={containerRef} className="relative h-full w-full select-none overflow-hidden bg-[#111114]">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          hoverCellRef.current = null;
          setHoveredNote(null);
        }}
        onDoubleClick={handleDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        onWheel={handleWheel}
        className={`block h-full w-full ${cursorCls}`}
      />

      {/* Quiet bottom-right status pill */}
      <div className="pointer-events-none absolute bottom-4 right-3 rounded border border-[#26262E] bg-[#18181C]/95 px-2.5 py-1 text-[10.5px] text-[#8A8A98]">
        {hoveredNote ? (
          <span className="font-mono tabular-nums text-[#D4D4DC]">
            {SKY_ABC_LABELS[hoveredNote.keyIdx]} ({getKeyLabel(hoveredNote.keyIdx, notationMode)} ·{" "}
            {skyKeyToNoteName(hoveredNote.keyIdx, pitchLevel)}) · {formatTimeMs(hoveredNote.time)} · L
            {hoveredNote.layer}
          </span>
        ) : (
          <span>滚轮横滚 · Ctrl+滚轮缩放 · 右键快删 · 双击加音</span>
        )}
      </div>
    </div>
  );
};
