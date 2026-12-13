import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Square,
  Zap,
} from "lucide-react";
import {
  autoplayPause,
  autoplayStart,
  autoplayStop,
  autoplayTestKey,
  DispatchMode,
  isTauriRuntime,
  relaunchAsAdmin,
} from "@/bridge/platform";
import { formatTimeMs, PcKeyLayout } from "@/core/skyTheory";
import { useStudioStore } from "@/store/studioStore";
import { RibbonMiniBow, ThemePanelMascot } from "@/themes/ThemeArtwork";
import { useEffectiveTheme } from "@/themes/useEffectiveTheme";

interface AutoPlayPanelProps {
  onRefreshWindows: () => Promise<void>;
  refreshingWindows: boolean;
}

/**
 * Docked Right Auto-Play Panel for the Perform Workspace.
 * Supports theme packs (colors, CTA ribbon badge, and peeking chibi mascot card).
 */
export const AutoPlayPanel: React.FC<AutoPlayPanelProps> = ({
  onRefreshWindows,
  refreshingWindows,
}) => {
  const sheet = useStudioStore((s) => s.sheet);
  const displayTimeMs = useStudioStore((s) => s.displayTimeMs);
  const speed = useStudioStore((s) => s.speed);
  const layer1Enabled = useStudioStore((s) => s.layer1Enabled);
  const layer2Enabled = useStudioStore((s) => s.layer2Enabled);
  const pcKeyLayout = useStudioStore((s) => s.pcKeyLayout);
  const pcWindows = useStudioStore((s) => s.pcWindows);
  const targetHwnd = useStudioStore((s) => s.targetHwnd);
  const selfElevated = useStudioStore((s) => s.selfElevated);
  const dispatchMode = useStudioStore((s) => s.dispatchMode);
  const autoPlayHoldMs = useStudioStore((s) => s.autoPlayHoldMs);
  const autoPlayCountdownSec = useStudioStore((s) => s.autoPlayCountdownSec);
  const autoPlayState = useStudioStore((s) => s.autoPlayState);
  const lastTestResult = useStudioStore((s) => s.lastTestResult);

  const pauseLocalAudio = useStudioStore((s) => s.pause);
  const setTargetHwnd = useStudioStore((s) => s.setTargetHwnd);
  const setPcKeyLayout = useStudioStore((s) => s.setPcKeyLayout);
  const setDispatchMode = useStudioStore((s) => s.setDispatchMode);
  const setAutoPlayHoldMs = useStudioStore((s) => s.setAutoPlayHoldMs);
  const setAutoPlayCountdownSec = useStudioStore((s) => s.setAutoPlayCountdownSec);
  const setAutoPlayState = useStudioStore((s) => s.setAutoPlayState);
  const setLastTestResult = useStudioStore((s) => s.setLastTestResult);
  const setToast = useStudioStore((s) => s.setToast);

  const { theme, showDecorations } = useEffectiveTheme();
  const useRibbonCta = theme.buttonLogos.autoPlayCtaIcon === "mini-bow";

  const [testingKey, setTestingKey] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [startFromBeginning, setStartFromBeginning] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const inTauri = isTauriRuntime();
  const selectedWin = pcWindows.find((w) => w.hwnd === targetHwnd) ?? null;
  const isRunning =
    autoPlayState.status === "playing" ||
    autoPlayState.status === "countdown" ||
    autoPlayState.status === "paused";
  const isPaused = autoPlayState.status === "paused";

  const handleRelaunchAdmin = async () => {
    try {
      await relaunchAsAdmin();
    } catch (err) {
      setToast(`提权重启失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleTestKey = async () => {
    if (!targetHwnd) {
      setToast("请先选择目标《光·遇》窗口句柄");
      return;
    }
    setTestingKey(true);
    try {
      const res = await autoplayTestKey({
        targetHwnd,
        dispatchMode,
        keyLayout: pcKeyLayout,
        keyIdx: 0,
        holdMs: autoPlayHoldMs,
      });
      setLastTestResult(res);
      setToast(res.message);
    } catch (err) {
      setToast(`单键测试失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setTestingKey(false);
    }
  };

  const handleStart = async () => {
    if (!targetHwnd) {
      setToast("请先选择目标《光·遇》窗口句柄");
      return;
    }
    setBusyAction(true);
    try {
      pauseLocalAudio();

      const filteredNotes = sheet.notes
        .filter((n) => (n.layer === 1 ? layer1Enabled : layer2Enabled))
        .map((n) => ({
          timeMs: Math.max(0, Math.round(n.time)),
          keyIdx: n.keyIdx,
          layer: n.layer,
        }));

      const startMs = startFromBeginning ? 0 : Math.max(0, Math.round(displayTimeMs));
      const state = await autoplayStart({
        targetHwnd,
        dispatchMode,
        keyLayout: pcKeyLayout,
        speed,
        startTimeMs: startMs,
        holdMs: autoPlayHoldMs,
        countdownSec: dispatchMode === "post_message" ? 0 : autoPlayCountdownSec,
        pauseOnFocusLoss: dispatchMode !== "post_message",
        notes: filteredNotes,
      });
      setAutoPlayState(state);
      if (state.message) setToast(state.message);
    } catch (err) {
      setToast(`启动自动弹奏失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(false);
    }
  };

  const progressPct =
    autoPlayState.totalNotes > 0
      ? Math.min(100, Math.round((autoPlayState.notesSent / autoPlayState.totalNotes) * 100))
      : 0;

  const ms = theme.tachie?.mascotStatus;
  const mascotStatusText =
    autoPlayState.status === "playing"
      ? `${ms?.playing ?? "正在演奏中"} (${progressPct}%)`
      : autoPlayState.status === "countdown"
        ? `${ms?.countdown ?? "即将开始"} ${autoPlayState.countdownRemaining}s`
        : autoPlayState.status === "paused"
          ? ms?.paused ?? "已暂停，随时继续"
          : autoPlayState.status === "finished"
            ? ms?.finished ?? "演奏完成！"
            : ms?.idle ?? "选好曲子一起演奏吧♪";

  return (
    <aside className="flex w-[288px] shrink-0 flex-col border-l border-[var(--st-border-subtle)] bg-[var(--st-bg-panel)] text-[12px] select-none transition-colors duration-200">
      {/* Header */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--st-border-divider)] px-3">
        <div className="flex items-center gap-2">
          {useRibbonCta && <RibbonMiniBow className="h-3 w-4 shrink-0" />}
          <span className="text-[12px] font-semibold text-[var(--st-text-primary)]">自动弹奏</span>
          {inTauri && (
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                selfElevated
                  ? "bg-[var(--st-status-ok-soft)] text-[var(--st-status-ok)]"
                  : "bg-[var(--st-bg-active)] text-[var(--st-text-secondary)]"
              }`}
            >
              {selfElevated ? "管理员" : "普通权限"}
            </span>
          )}
        </div>
        {inTauri && (
          <button
            type="button"
            onClick={() => void onRefreshWindows()}
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--st-text-secondary)] hover:bg-[var(--st-bg-hover)] hover:text-[var(--st-text-primary)] transition-colors cursor-pointer"
            title="重新扫描游戏窗口"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingWindows ? "animate-spin" : ""}`} />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {!inTauri ? (
          <div className="rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] p-3 text-[11px] leading-relaxed text-[var(--st-text-secondary)]">
            当前为浏览器预览模式。请在桌面端运行{" "}
            <code className="font-mono text-[var(--st-text-primary)]">sky-tune-studio</code> 使用 Win32 窗口句柄自动弹奏。
          </div>
        ) : (
          <>
            {/* 1. Target Window */}
            <section className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[var(--st-text-secondary)]">目标窗口 ({pcWindows.length})</span>
                {selectedWin && (
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-medium ${
                      selectedWin.uipiBlocked
                        ? "text-[var(--st-status-warn)]"
                        : "text-[var(--st-status-ok)]"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        selectedWin.uipiBlocked
                          ? "bg-[var(--st-status-warn)]"
                          : "bg-[var(--st-status-ok)]"
                      }`}
                    />
                    {selectedWin.uipiBlocked ? "UIPI 受限" : "权限匹配"}
                  </span>
                )}
              </div>

              <select
                value={targetHwnd ?? ""}
                onChange={(e) => {
                  setTargetHwnd(e.target.value ? Number(e.target.value) : null);
                  setLastTestResult(null);
                }}
                disabled={isRunning}
                className="h-8 w-full rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] px-2 text-[11px] text-[var(--st-text-primary)] focus:border-[var(--st-accent-l1)] focus:outline-none"
              >
                <option value="">-- 选择《光·遇》窗口 --</option>
                {pcWindows.map((w) => (
                  <option key={w.hwnd} value={w.hwnd}>
                    {w.isSkyCandidate ? "[Sky] " : ""}
                    {w.title} ({w.processName || w.className})
                  </option>
                ))}
              </select>

              {selectedWin && (
                <div className="flex items-center justify-between font-mono text-[10px] text-[var(--st-text-muted)]">
                  <span className="truncate">{selectedWin.className}</span>
                  <span>0x{selectedWin.hwnd.toString(16).toUpperCase()}</span>
                </div>
              )}

              {selectedWin?.uipiBlocked && (
                <div className="rounded-md border border-[var(--st-status-warn)]/35 bg-[var(--st-status-warn-soft)] p-2.5 text-[11px] text-[var(--st-status-warn-text)]">
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--st-status-warn)]" />
                    <div className="space-y-1.5">
                      <div className="font-medium text-[var(--st-text-primary)]">游戏以管理员权限运行</div>
                      <p className="leading-relaxed">
                        需提权重启 Studio，否则 Windows UIPI 会拦截键盘投递。
                      </p>
                      <button
                        type="button"
                        onClick={handleRelaunchAdmin}
                        className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--st-status-warn)] px-2.5 text-[11px] font-semibold text-[#111114] hover:opacity-90 cursor-pointer"
                      >
                        以管理员身份重启 (UAC)
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* 2. Primary Action & Start Options */}
            <section className="space-y-2 border-t border-[var(--st-border-divider)] pt-3">
              {/* Start Position Segmented Pill */}
              <div className="grid grid-cols-2 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] p-0.5 text-[11px]">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setStartFromBeginning(true)}
                  className={`rounded py-1 font-medium transition-colors cursor-pointer ${
                    startFromBeginning
                      ? "bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
                      : "text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)]"
                  }`}
                >
                  从头开始
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setStartFromBeginning(false)}
                  className={`rounded py-1 font-medium tabular-nums transition-colors cursor-pointer ${
                    !startFromBeginning
                      ? "bg-[var(--st-bg-active)] text-[var(--st-text-primary)]"
                      : "text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)]"
                  }`}
                >
                  从 {formatTimeMs(displayTimeMs, false)}
                </button>
              </div>

              {/* Primary Play / Stop CTA */}
              {!isRunning ? (
                <button
                  type="button"
                  onClick={handleStart}
                  disabled={!targetHwnd || busyAction}
                  className="flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-[var(--st-cta-bg)] text-[12px] font-semibold text-[var(--st-cta-text)] hover:bg-[var(--st-cta-hover)] disabled:opacity-35 transition-colors cursor-pointer"
                >
                  {useRibbonCta ? (
                    <RibbonMiniBow className="h-3.5 w-4 shrink-0" />
                  ) : (
                    <Play className="h-3.5 w-3.5 fill-current" />
                  )}
                  <span>开始自动弹奏 · {speed.toFixed(2)}x</span>
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void autoplayPause(!isPaused)}
                    className="flex h-9 items-center justify-center gap-1.5 rounded-md border border-[var(--st-border-strong)] bg-[var(--st-bg-active)] text-[12px] font-medium text-[var(--st-text-primary)] hover:bg-[var(--st-bg-hover)] cursor-pointer"
                  >
                    {isPaused ? (
                      <>
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>继续 (F9)</span>
                      </>
                    ) : (
                      <>
                        <Pause className="h-3.5 w-3.5 fill-current" />
                        <span>暂停 (F9)</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void autoplayStop()}
                    className="flex h-9 items-center justify-center gap-1.5 rounded-md bg-[var(--st-status-danger)] text-[12px] font-semibold text-white hover:opacity-90 cursor-pointer"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>急停 (F8)</span>
                  </button>
                </div>
              )}

              {/* Single-key Diagnostic Button */}
              <button
                type="button"
                onClick={handleTestKey}
                disabled={!targetHwnd || testingKey || isRunning}
                className="flex h-7 w-full items-center justify-center gap-1.5 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-elevated)] text-[11px] font-medium text-[var(--st-text-body)] hover:bg-[var(--st-bg-hover)] disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Zap className="h-3 w-3 text-[var(--st-accent-l1)]" />
                <span>{testingKey ? "测试发送中..." : "测试单键 A1 发声"}</span>
              </button>

              {lastTestResult && (
                <div
                  className={`flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] ${
                    lastTestResult.ok
                      ? "border-[var(--st-status-ok)]/35 bg-[var(--st-status-ok-soft)] text-[var(--st-status-ok-text)]"
                      : "border-[var(--st-status-danger)]/35 bg-[var(--st-status-danger-soft)] text-[var(--st-status-danger-text)]"
                  }`}
                >
                  {lastTestResult.ok ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--st-status-ok)]" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--st-status-danger)]" />
                  )}
                  <span className="leading-snug">{lastTestResult.message}</span>
                </div>
              )}

              {/* Live Progress Card */}
              {(isRunning || autoPlayState.message) && (
                <div className="rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] p-2.5 text-[11px]">
                  <div className="flex items-center justify-between text-[var(--st-text-body)]">
                    <span className="font-medium">
                      {autoPlayState.status === "countdown"
                        ? `切入游戏倒计时 ${autoPlayState.countdownRemaining}s`
                        : autoPlayState.status === "playing"
                          ? "正在弹奏"
                          : autoPlayState.status === "paused"
                            ? "已暂停"
                            : autoPlayState.status === "finished"
                              ? "演奏完成"
                              : "已停止"}
                    </span>
                    <span className="font-mono text-[10.5px] tabular-nums text-[var(--st-text-secondary)]">
                      {autoPlayState.notesSent}/{autoPlayState.totalNotes} ({progressPct}%)
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--st-bg-active)]">
                    <div
                      className="h-full rounded-full bg-[var(--st-accent-l1)] transition-[width] duration-100"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  {autoPlayState.message && (
                    <div className="mt-1.5 text-[10px] leading-snug text-[var(--st-text-muted)]">
                      {autoPlayState.message}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 3. Collapsible Advanced Parameters */}
            <section className="border-t border-[var(--st-border-divider)] pt-2.5">
              <button
                type="button"
                onClick={() => setAdvancedOpen((v) => !v)}
                className="flex w-full items-center justify-between py-1 text-[11px] font-medium text-[var(--st-text-secondary)] hover:text-[var(--st-text-primary)] cursor-pointer"
              >
                <span>投递与键位参数</span>
                {advancedOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>

              {advancedOpen && (
                <div className="mt-2 space-y-2.5">
                  <label className="flex flex-col gap-1">
                    <span className="text-[10.5px] text-[var(--st-text-secondary)]">投递模式</span>
                    <select
                      value={dispatchMode}
                      onChange={(e) => setDispatchMode(e.target.value as DispatchMode)}
                      disabled={isRunning}
                      className="h-7 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] px-2 text-[11px] text-[var(--st-text-primary)]"
                    >
                      <option value="foreground_send_input">前台扫描码 SendInput (推荐)</option>
                      <option value="post_message">后台 PostMessage (不抢焦点)</option>
                      <option value="foreground_post_message">前台 PostMessage</option>
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[10.5px] text-[var(--st-text-secondary)]">游戏内键位映射</span>
                    <select
                      value={pcKeyLayout}
                      onChange={(e) => setPcKeyLayout(e.target.value as PcKeyLayout)}
                      disabled={isRunning}
                      className="h-7 rounded-md border border-[var(--st-border-subtle)] bg-[var(--st-bg-input)] px-2 text-[11px] text-[var(--st-text-primary)]"
                    >
                      <option value="yuiop">YUIOP / HJKL; / NM,./</option>
                      <option value="qwert">QWERT / ASDFG / ZXCVB</option>
                      <option value="12345">12345 / QWERT / ASDFG</option>
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <div className="flex justify-between text-[10.5px] text-[var(--st-text-secondary)]">
                      <span>按键按住时长</span>
                      <span className="font-mono tabular-nums text-[var(--st-text-body)]">
                        {autoPlayHoldMs}ms
                      </span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={120}
                      step={5}
                      value={autoPlayHoldMs}
                      onChange={(e) => setAutoPlayHoldMs(parseInt(e.target.value, 10))}
                      disabled={isRunning}
                      className="studio-slider w-full"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <div className="flex justify-between text-[10.5px] text-[var(--st-text-secondary)]">
                      <span>切窗准备倒计时</span>
                      <span className="font-mono tabular-nums text-[var(--st-text-body)]">
                        {dispatchMode === "post_message" ? "0s" : `${autoPlayCountdownSec}s`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={5}
                      step={1}
                      value={dispatchMode === "post_message" ? 0 : autoPlayCountdownSec}
                      onChange={(e) => setAutoPlayCountdownSec(parseInt(e.target.value, 10))}
                      disabled={isRunning || dispatchMode === "post_message"}
                      className="studio-slider w-full"
                    />
                  </label>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* Optional Chibi Mascot Card when provided by an imported theme pack */}
      {showDecorations && theme.decorations.panelFooterMascot && theme.tachie?.chibiUrl && (
        <ThemePanelMascot
          chibiUrl={theme.tachie.chibiUrl}
          name={theme.tachie.name}
          statusText={mascotStatusText}
        />
      )}

      {/* Quiet Hotkey Reference Footer */}
      <div className="border-t border-[var(--st-border-divider)] px-3 py-2 text-[10px] text-[var(--st-text-muted)]">
        全局快捷键：F8 急停 · F9 暂停/继续
      </div>
    </aside>
  );
};
