import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { CONSTANT_APP_SHELL } from "@/lib/designConfig";

export default function HomePage() {
  return (
    <main className={`flex h-dvh flex-col overflow-hidden ${CONSTANT_APP_SHELL.shellClass}`}>
      <header className="shrink-0 border-b border-[#efe9de]/[0.08] bg-[#12110f]">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-[#e5853b]" />
            <span className="text-base font-medium tracking-tight text-[#efe9de]">
              DualBooth
            </span>
          </div>
          <span className="font-mono text-xs text-[#8a847a]">
            Peer-to-peer · Zero storage
          </span>
        </div>
      </header>

      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col justify-between px-6 py-6 sm:py-8 overflow-hidden">
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          <div>
            <p className="font-mono text-xs text-[#e5853b]">
              Remote self-photo studio
            </p>

            <h1 className="mt-4 text-4xl font-medium tracking-[-0.02em] leading-[1.06] text-[#efe9de] sm:text-6xl">
              Two cameras.
              <br />
              One photostrip.
            </h1>

            <p className="mt-5 max-w-md text-base leading-relaxed text-[#aaa398]">
              Open a private booth room, share the link, and shoot three
              synchronized frames side-by-side. Compose strips and studio
              backdrops directly in your browser.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                href="/create"
                className={`inline-flex h-12 items-center gap-2 rounded-lg px-5 text-sm transition-colors ${CONSTANT_APP_SHELL.buttonPrimaryClass}`}
              >
                Step into the booth
                <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
              </Link>
              <span className="text-xs text-[#8a847a]">
                No signup · Free HD export
              </span>
            </div>
          </div>

          {/* Physical Print Objects (zero emojis, quiet material craft) */}
          <div className="relative flex min-h-[340px] items-center justify-center">
            <div className="w-44 -translate-x-8 -rotate-3 rounded-lg border border-[#efe9de]/[0.08] bg-[#1c1a18] p-3 shadow-2xl">
              <div className="mb-2 flex justify-between font-mono text-xs text-[#8a847a]">
                <span>01A</span>
                <span>400</span>
              </div>
              <div className="space-y-1.5">
                {[1, 2, 3].map((r) => (
                  <div key={r} className="grid grid-cols-2 gap-1">
                    <div className="aspect-[4/3] rounded bg-[#262421]" />
                    <div className="aspect-[4/3] rounded bg-[#2e2b27]" />
                  </div>
                ))}
              </div>
              <p className="mt-2.5 text-center font-mono text-xs text-[#8a847a]">
                35mm negative
              </p>
            </div>

            <div className="relative z-10 w-48 translate-x-6 rotate-2 rounded-lg bg-[#efe9de] p-3.5 text-[#1c1a18] shadow-[0_24px_48px_rgba(0,0,0,0.65)]">
              <div className="space-y-1.5">
                {[1, 2, 3].map((idx) => (
                  <div key={idx} className="grid grid-cols-2 gap-1">
                    <div className="aspect-[4/3] rounded-sm bg-[#d9d0c1]" />
                    <div className="aspect-[4/3] rounded-sm bg-[#cfc5b4]" />
                  </div>
                ))}
              </div>
              <div className="mt-3 border-t border-[#1c1a18]/15 pt-2 text-center">
                <div className="text-xs font-medium tracking-tight">
                  DualBooth
                </div>
                <div className="font-mono text-xs text-[#5e554a] tabular-nums">
                  1/3 · 2/3 · 3/3
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="grid gap-6 border-t border-[#efe9de]/[0.08] pt-5 sm:grid-cols-3">
          <div>
            <p className="font-mono text-xs text-[#8a847a]">01 · Alignment</p>
            <p className="mt-1.5 text-sm font-medium text-[#efe9de]">
              Fixed left and right seam
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#aaa398]">
              Host stays left and guest stays right on both screens with
              cross-seam pose guides.
            </p>
          </div>
          <div>
            <p className="font-mono text-xs text-[#8a847a]">02 · Studio</p>
            <p className="mt-1.5 text-sm font-medium text-[#efe9de]">
              64 combos and backdrops
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#aaa398]">
              Switch formats, lighting, editions, live GIF export, and studio
              backdrops after shooting.
            </p>
          </div>
          <div>
            <p className="font-mono text-xs text-[#8a847a]">03 · Privacy</p>
            <p className="mt-1.5 text-sm font-medium text-[#efe9de]">
              Direct browser transfer
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#aaa398]">
              Photos travel peer-to-peer over WebRTC and never touch our servers.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
