"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Camera, Loader2, ShieldCheck } from "lucide-react";
import { createRoom } from "@/lib/api";
import {
  CONSTANT_APP_SHELL,
  DEFAULT_DESIGN_CONFIG,
  resolveDesignTokens,
  type DesignConfig,
} from "@/lib/designConfig";
import { ThemeSelector } from "@/components/ThemeSelector";

export default function CreateBoothPage() {
  const router = useRouter();
  const [design, setDesign] = useState<DesignConfig>(DEFAULT_DESIGN_CONFIG);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tokens = resolveDesignTokens(design);
  const formatId = tokens.format.id;
  const isFilm = formatId === "film_negative";
  const isPolaroid = formatId === "polaroid";
  const isContact = formatId === "contact_sheet";

  const handleCreate = async () => {
    setCreating(true);
    setError(null);
    try {
      const room = await createRoom(design);
      sessionStorage.setItem(
        `dualbooth_session_${room.room_id}`,
        JSON.stringify({
          role: room.role,
          session_id: room.session_id,
          design: room.design,
        })
      );
      router.push(`/booth/${room.room_id}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create booth room"
      );
      setCreating(false);
    }
  };

  const renderPreviewCell = (who: string) => (
    <div
      className={`relative aspect-[4/3] overflow-hidden bg-[#262421] ${
        tokens.styling.roundedCells ? "rounded-lg" : "rounded-sm"
      } ${tokens.styling.doubleFrame ? "ring-1 ring-current" : ""}`}
      style={{ filter: tokens.styling.previewFilterCss }}
    >
      <div className="flex h-full w-full items-center justify-center bg-[#2e2b27] text-xs font-medium text-[#efe9de]">
        {who}
      </div>
      {tokens.styling.rimColor && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(circle at 50% 45%, rgba(255,255,255,${tokens.styling.ringLightAlpha * 0.6}) 0%, transparent 55%, ${tokens.styling.rimColor} 100%)`,
          }}
        />
      )}
      {tokens.styling.lightLeak && (
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-orange-500/35 via-amber-400/10 to-transparent" />
      )}
      {tokens.styling.lcdTimestamp && (
        <span className="pointer-events-none absolute bottom-1 right-1.5 font-mono text-xs text-orange-400">
          &apos;26
        </span>
      )}
    </div>
  );

  return (
    <main className={`flex h-dvh flex-col overflow-hidden ${CONSTANT_APP_SHELL.shellClass}`}>
      <div className="mx-auto flex h-full w-full max-w-5xl flex-col gap-3 overflow-hidden px-5 py-3.5">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#aaa398] transition-colors hover:text-[#efe9de]"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
              Back to DualBooth
            </Link>
            <h1 className="mt-1 text-2xl font-medium tracking-tight text-[#efe9de]">
              Set up your booth
            </h1>
          </div>
          <p className="text-xs text-[#aaa398]">
            Choose your starting strip palette, format, and photo lighting.
          </p>
        </div>

        <div className="grid min-h-0 flex-1 items-stretch gap-5 overflow-hidden lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          <div className="flex min-h-0 flex-col justify-between gap-3">
            <ThemeSelector
              design={design}
              onChange={(patch) => setDesign((prev) => ({ ...prev, ...patch }))}
              showCaptionInput={false}
            />

            <div className="space-y-2.5">
              <div className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs ${CONSTANT_APP_SHELL.surfaceClass}`}>
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#8a847a]" strokeWidth={1.5} />
                <span className="text-[#aaa398]">
                  Photos are sent directly to your partner and never stored on our servers. No account or mic required.
                </span>
              </div>

              {error && (
                <div className="rounded-xl border border-[#e5484d]/30 bg-[#e5484d]/10 px-3 py-2 text-xs text-[#e5484d]">
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={creating}
                onClick={handleCreate}
                className={`inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg px-5 text-sm transition-colors disabled:opacity-50 ${CONSTANT_APP_SHELL.buttonPrimaryClass}`}
              >
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
                    Creating room
                  </>
                ) : (
                  <>
                    <Camera className="h-4 w-4" strokeWidth={1.5} />
                    Create and enter booth
                  </>
                )}
              </button>
            </div>
          </div>

          <div className={`flex min-h-0 flex-col overflow-hidden rounded-2xl p-3.5 ${CONSTANT_APP_SHELL.surfaceClass}`}>
            <p className="mb-2 shrink-0 text-xs font-medium text-[#aaa398]">
              Live strip preview
            </p>

            <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
              {isPolaroid ? (
                <div className={`mx-auto w-full max-w-[185px] space-y-1.5 rounded-xl p-2 ${tokens.theme.surfaceClass}`}>
                  {[1, 2, 3].map((row, idx) => (
                    <div
                      key={row}
                      className="rounded-md bg-white p-1.5 pb-2.5 shadow-md"
                      style={{
                        transform:
                          idx === 0
                            ? "rotate(-1.8deg)"
                            : idx === 1
                              ? "rotate(1.5deg)"
                              : "rotate(-1deg)",
                      }}
                    >
                      <div className="grid grid-cols-2 gap-1">
                        {renderPreviewCell("Host")}
                        {renderPreviewCell("Guest")}
                      </div>
                      <div className="mt-1 text-center font-serif text-[11px] text-neutral-600">
                        Moment {row}
                      </div>
                    </div>
                  ))}
                </div>
              ) : isFilm ? (
                <div className="mx-auto w-full max-w-[190px] rounded-lg border border-zinc-800 bg-[#0e0e10] p-2 text-amber-400">
                  <div className="flex gap-1.5">
                    <div className="flex w-2 flex-col justify-around py-1">
                      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                        <span key={i} className="h-2 w-full rounded-sm bg-zinc-200" />
                      ))}
                    </div>
                    <div className="flex-1 space-y-1.5 py-0.5">
                      {[1, 2, 3].map((row) => (
                        <div key={row}>
                          <div className="mb-0.5 font-mono text-[10px]">
                            0{row}A
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            {renderPreviewCell("Host")}
                            {renderPreviewCell("Guest")}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex w-2 flex-col justify-around py-1">
                      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                        <span key={i} className="h-2 w-full rounded-sm bg-zinc-200" />
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  className={`mx-auto w-full ${isContact ? "max-w-[225px]" : "max-w-[190px]"} rounded-xl p-2.5 ${tokens.theme.surfaceClass}`}
                >
                  {isContact && (
                    <div className={`mb-1.5 flex justify-between font-mono text-[11px] ${tokens.theme.textClass}`}>
                      <span>Sheet</span>
                      <span>3/3</span>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    {[1, 2, 3].map((row) => (
                      <div key={row}>
                        <div className="grid grid-cols-2 gap-1">
                          {renderPreviewCell("Host")}
                          {renderPreviewCell("Guest")}
                        </div>
                        {isContact && (
                          <div className={`mt-0.5 flex justify-between font-mono text-[10px] ${tokens.theme.mutedTextClass}`}>
                            <span>0{row}L</span>
                            <span>0{row}R</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className={`mt-2 text-center ${tokens.theme.textClass}`}>
                    <div className="text-xs font-medium">DualBooth</div>
                    <div className={`text-[11px] ${tokens.theme.mutedTextClass}`}>
                      {tokens.theme.name} · {tokens.format.name}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
