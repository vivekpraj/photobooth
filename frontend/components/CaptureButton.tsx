"use client";

import { Loader2 } from "lucide-react";
import type { ResolvedDesignTokens } from "@/lib/designConfig";

interface CaptureButtonProps {
  tokens?: ResolvedDesignTokens;
  disabled: boolean;
  isCapturing: boolean;
  shotIndex: number; // 0, 1, 2
  onClick: () => void;
}

export function CaptureButton({
  disabled,
  isCapturing,
  shotIndex,
  onClick,
}: CaptureButtonProps) {
  const shotLabel = `${Math.min(3, shotIndex + 1)}/3`;

  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        aria-label={`Take shot ${shotLabel}`}
        disabled={disabled || isCapturing}
        onClick={onClick}
        className="group relative flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#efe9de]/75 bg-[#262421] p-1.5 transition-[transform,border-color] duration-150 hover:border-[#efe9de] active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span className="flex h-full w-full items-center justify-center rounded-full bg-[#efe9de] text-[#161513] transition-colors group-hover:bg-[#e2dacb]">
          {isCapturing ? (
            <Loader2 className="h-5 w-5 animate-spin text-[#161513]" strokeWidth={1.5} />
          ) : (
            <span className="font-mono text-xs font-medium tabular-nums">
              {shotLabel}
            </span>
          )}
        </span>
      </button>
    </div>
  );
}
