import React from "react";
import { AutoPlayPanel } from "@/components/AutoPlayPanel";
import { SkyKeyboard } from "@/components/SkyKeyboard";
import { WaterfallCanvas } from "@/components/WaterfallCanvas";
import { useStudioStore } from "@/store/studioStore";

interface PerformWorkspaceProps {
  onRefreshWindows: () => Promise<void>;
  refreshingWindows: boolean;
}

/**
 * Tab 1 — Perform Workspace:
 * Focused visual flow for auditioning, practicing, and PC Auto-Play.
 * Left-to-right: [Waterfall Stage + collapsible 3x5 Sky Pad] | [Docked Auto-Play Panel]
 */
export const PerformWorkspace: React.FC<PerformWorkspaceProps> = ({
  onRefreshWindows,
  refreshingWindows,
}) => {
  const keyboardVisible = useStudioStore((s) => s.keyboardVisible);
  const autoPlayDockOpen = useStudioStore((s) => s.autoPlayDockOpen);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="min-h-0 flex-1 overflow-hidden">
          <WaterfallCanvas />
        </div>
        {keyboardVisible && <SkyKeyboard />}
      </div>

      {autoPlayDockOpen && (
        <AutoPlayPanel
          onRefreshWindows={onRefreshWindows}
          refreshingWindows={refreshingWindows}
        />
      )}
    </div>
  );
};
