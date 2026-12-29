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
    <main className={`min-h-screen ${CONSTANT_APP_SHELL.shellClass}`}>
      <div className="mx-auto max-w-4xl px-6 py-8 sm:py-12">
        <Link
          href="/"
          className="mb-6 inline-flex items-center gap-2 text-xs font-medium text-[#aaa398] transition-colors hover:text-[#efe9de]"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
          Back to DualBooth
        </Link>

        <div className="mb-6">
          <h1 className="text-3xl font-medium tracking-tight text-[#efe9de]">
            Set up your booth
          </h1>
          <p className="mt-1.5 text-sm text-[#aaa398]">
            Choose your starting strip palette, format, and photo lighting.
          </p>
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          <ThemeSelector
            design={design}
            onChange={(patch) => setDesign((prev) => ({ ...prev, ...patch }))}
            showCaptionInput={false}
          />

          <div className={`rounded-2xl p-5 ${CONSTANT_APP_SHELL.surfaceClass}`}>
            <p className="mb-4 text-xs font-medium text-[#aaa398]">
              Live strip preview
            </p>

            {isPolaroid ? (
              <div className={`mx-auto max-w-[235px] space-y-2.5 rounded-xl p-3 ${tokens.theme.surfaceClass}`}>
                {[1, 2, 3].map((row, idx) => (
                  <div
                    key={row}
                    className="rounded-md bg-white p-2 pb-4 shadow-md"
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
                    <div className="mt-1.5 text-center font-serif text-xs text-neutral-600">
                      Moment {row}
                    </div>
                  </div>
                ))}
              </div>
            ) : isFilm ? (
              <div className="mx-auto max-w-[235px] rounded-lg border border-zinc-800 bg-[#0e0e10] p-2.5 text-amber-400">
                <div className="flex gap-1.5">
                  <div className="flex w-2.5 flex-col justify-around py-1">
                    {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                      <span key={i} className="h-2.5 w-full rounded-sm bg-zinc-200" />
                    ))}
                  </div>
                  <div className="flex-1 space-y-2 py-1">
                    {[1, 2, 3].map((row) => (
                      <div key={row}>
                        <div className="mb-0.5 font-mono text-xs">
                          0{row}A
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {renderPreviewCell("Host")}
                          {renderPreviewCell("Guest")}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex w-2.5 flex-col justify-around py-1">
                    {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                      <span key={i} className="h-2.5 w-full rounded-sm bg-zinc-200" />
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div
                className={`mx-auto ${isContact ? "max-w-[265px]" : "max-w-[220px]"} rounded-xl p-3 ${tokens.theme.surfaceClass}`}
              >
                {isContact && (
                  <div className={`mb-2 flex justify-between font-mono text-xs ${tokens.theme.textClass}`}>
                    <span>Sheet</span>
                    <span>3/3</span>
                  </div>
                )}
                <div className="space-y-2">
                  {[1, 2, 3].map((row) => (
                    <div key={row}>
                      <div className="grid grid-cols-2 gap-1.5">
                        {renderPreviewCell("Host")}
                        {renderPreviewCell("Guest")}
                      </div>
                      {isContact && (
                        <div className={`mt-1 flex justify-between font-mono text-xs ${tokens.theme.mutedTextClass}`}>
                          <span>0{row}L</span>
                          <span>0{row}R</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className={`mt-3 text-center ${tokens.theme.textClass}`}>
                  <div className="text-xs font-medium">DualBooth</div>
                  <div className={`text-xs ${tokens.theme.mutedTextClass}`}>
                    {tokens.theme.name} · {tokens.format.name}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className={`mt-6 flex items-start gap-2.5 rounded-xl p-4 text-xs ${CONSTANT_APP_SHELL.surfaceClass}`}>
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#8a847a]" strokeWidth={1.5} />
          <span className="text-[#aaa398]">
            Photos are sent directly to your partner in this room and are never
            stored on our servers. No account or microphone required.
          </span>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-[#e5484d]/30 bg-[#e5484d]/10 p-3 text-xs text-[#e5484d]">
            {error}
          </div>
        )}

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            disabled={creating}
            onClick={handleCreate}
            className={`inline-flex h-11 items-center gap-2 rounded-lg px-5 text-sm transition-colors disabled:opacity-50 ${CONSTANT_APP_SHELL.buttonPrimaryClass}`}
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
    </main>
  );
}
