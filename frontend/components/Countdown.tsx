"use client";

import { AnimatePresence, motion } from "framer-motion";

interface CountdownProps {
  seconds: number | null;
  shotNumber: number;
  bounce?: boolean;
}

export function Countdown({ seconds, shotNumber }: CountdownProps) {
  return (
    <AnimatePresence>
      {seconds !== null && (
        <motion.div
          key={`cd-${shotNumber}-${seconds}`}
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.04 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
          className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#12110f]/45"
        >
          <span className="mb-2 rounded-md bg-[#12110f]/85 px-3 py-1 font-mono text-xs text-[#efe9de] tabular-nums border border-[#efe9de]/[0.08]">
            Shot {shotNumber}/3
          </span>
          <span className="text-7xl font-medium text-[#efe9de] tabular-nums sm:text-8xl">
            {seconds}
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
