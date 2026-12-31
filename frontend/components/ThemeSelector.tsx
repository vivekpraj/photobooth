"use client";

import { useState } from "react";
import {
  ALL_PHOTOSTRIP_FORMATS,
  ALL_VISUAL_STYLINGS,
  ALL_WEBSITE_THEMES,
  CONSTANT_APP_SHELL,
  type DesignConfig,
} from "@/lib/designConfig";

interface ThemeSelectorProps {
  design: DesignConfig;
  onChange: (patch: Partial<DesignConfig>) => void;
  showThemePicker?: boolean;
  showCaptionInput?: boolean;
}

type StudioTab = "palette" | "format" | "lighting" | "caption";

export function ThemeSelector({
  design,
  onChange,
  showThemePicker = true,
  showCaptionInput = true,
}: ThemeSelectorProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>(
    showThemePicker ? "palette" : "format"
  );

  const tabs: Array<{ id: StudioTab; label: string; show: boolean }> = [
    { id: "palette", label: "Palette", show: showThemePicker },
    { id: "format", label: "Format", show: true },
    { id: "lighting", label: "Lighting", show: true },
    { id: "caption", label: "Caption", show: showCaptionInput },
  ];

  return (
    <div className={`space-y-3 rounded-2xl p-3.5 ${CONSTANT_APP_SHELL.surfaceClass}`}>
      <div className="flex flex-wrap gap-1.5 border-b border-[#efe9de]/[0.08] pb-2.5">
        {tabs
          .filter((t) => t.show)
          .map((t) => {
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`h-8 rounded-lg px-3.5 text-xs font-medium transition-colors ${
                  isActive
                    ? "bg-[#262421] text-[#efe9de] border border-[#efe9de]/[0.14]"
                    : "text-[#aaa398] border border-transparent hover:text-[#efe9de]"
                }`}
              >
                {t.label}
              </button>
            );
          })}
      </div>

      {activeTab === "palette" && showThemePicker && (
        <div className="grid grid-cols-2 gap-2.5">
          {ALL_WEBSITE_THEMES.map((item) => {
            const active = design.website_theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChange({ website_theme: item.id })}
                className={`flex items-center justify-between rounded-xl px-3.5 py-3 text-left text-xs transition-colors ${
                  active
                    ? "bg-[#262421] text-[#efe9de] border border-[#e5853b]/70"
                    : "bg-[#161513] text-[#aaa398] border border-[#efe9de]/[0.08] hover:text-[#efe9de]"
                }`}
              >
                <div>
                  <div className="font-medium text-[#efe9de]">{item.name}</div>
                  <div className="mt-0.5 text-xs text-[#8a847a]">{item.subtitle}</div>
                </div>
                <div className="flex -space-x-1">
                  {item.swatchColors.map((hex) => (
                    <span
                      key={hex}
                      className="h-3.5 w-3.5 rounded-full border border-[#efe9de]/30"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {activeTab === "format" && (
        <div className="grid grid-cols-2 gap-2.5">
          {ALL_PHOTOSTRIP_FORMATS.map((item) => {
            const active = design.photostrip_format === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChange({ photostrip_format: item.id })}
                className={`rounded-xl px-3.5 py-3 text-left text-xs transition-colors ${
                  active
                    ? "bg-[#262421] text-[#efe9de] border border-[#e5853b]/70"
                    : "bg-[#161513] text-[#aaa398] border border-[#efe9de]/[0.08] hover:text-[#efe9de]"
                }`}
              >
                <div className="font-medium text-[#efe9de]">{item.name}</div>
                <div className="mt-0.5 text-xs text-[#8a847a]">{item.subtitle}</div>
              </button>
            );
          })}
        </div>
      )}

      {activeTab === "lighting" && (
        <div className="grid grid-cols-2 gap-2.5">
          {ALL_VISUAL_STYLINGS.map((item) => {
            const active = design.visual_styling === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChange({ visual_styling: item.id })}
                className={`rounded-xl px-3.5 py-3 text-left text-xs transition-colors ${
                  active
                    ? "bg-[#262421] text-[#efe9de] border border-[#e5853b]/70"
                    : "bg-[#161513] text-[#aaa398] border border-[#efe9de]/[0.08] hover:text-[#efe9de]"
                }`}
              >
                <div className="font-medium text-[#efe9de]">{item.name}</div>
                <div className="mt-0.5 text-xs text-[#8a847a]">{item.subtitle}</div>
              </button>
            );
          })}
        </div>
      )}

      {activeTab === "caption" && showCaptionInput && (
        <div>
          <label
            htmlFor="strip-caption"
            className="mb-2 block text-xs font-medium text-[#aaa398]"
          >
            Strip caption
          </label>
          <input
            id="strip-caption"
            type="text"
            maxLength={60}
            value={design.caption}
            onChange={(e) => onChange({ caption: e.target.value.slice(0, 60) })}
            placeholder="Late night Tokyo and NYC"
            className={`h-10 w-full rounded-lg px-3.5 text-sm outline-none transition-colors ${CONSTANT_APP_SHELL.inputClass}`}
          />
        </div>
      )}
    </div>
  );
}
