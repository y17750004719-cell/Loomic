"use client";
import { AnimatePresence, motion } from "framer-motion";
// ── Agent button animation variants ──
const agentButtonVariants = {
  hidden: {
    opacity: 0,
    scale: 0.9,
    transition: {
      duration: 0, // Instant exit to prevent layout shift
    },
  },
  visible: {
    opacity: 1,
    scale: 1,
    transition: {
      duration: 0.2,
      delay: 0.3, // Wait for sidebar width animation to complete (300ms)
      ease: [0, 0, 0.2, 1] as const, // ease-out
    },
  },
};

export function AgentOpenButton({
  open,
  onOpen,
}: { open: boolean; onOpen: () => void }) {
  return (
    <div className="absolute top-3 right-3 z-20">
      {/* Reserve space for Agent button to prevent layout shift */}
      <div className="relative w-[72px] h-[30px]">
        <AnimatePresence>
          {!open && (
            <motion.button
              onClick={onOpen}
              type="button"
              className="absolute inset-0 inline-flex items-center justify-center gap-1.5 rounded-full border border-border bg-background px-3 py-1.5 text-xs text-foreground hover:bg-accent transition-colors"
              initial="hidden"
              animate="visible"
              exit="hidden"
              variants={agentButtonVariants}
            >
              <svg
                aria-hidden="true"
                className="size-4 md:size-3.5"
                viewBox="0 0 24 24"
                fill="none"
              >
                <path
                  fill="currentColor"
                  fillOpacity={0.9}
                  d="M18.25 3c2.071 0 3.946 2.16 3.946 4.23L22 15.75a3.75 3.75 0 0 1-3.75 3.75h-2.874a.25.25 0 0 0-.16.058l-2.098 1.738a1.75 1.75 0 0 1-2.24-.007l-2.065-1.73a.25.25 0 0 0-.162-.059H5.75A3.75 3.75 0 0 1 2 15.75v-9A3.75 3.75 0 0 1 5.75 3zM7.5 10q-.053 0-.104.005a1.25 1.25 0 0 0-1.14 1.117l-.006.128.007.128a1.25 1.25 0 1 0 1.37-1.371l-.02-.002A1 1 0 0 0 7.5 10m4.5 0q-.053 0-.104.005a1.25 1.25 0 0 0-1.14 1.117l-.006.128.007.128a1.25 1.25 0 1 0 1.37-1.371l-.02-.002A1 1 0 0 0 12 10m4.5 0q-.053 0-.105.005a1.25 1.25 0 0 0-1.138 1.117l-.007.128.007.128a1.25 1.25 0 1 0 1.37-1.371l-.02-.002A1 1 0 0 0 16.5 10"
                />
              </svg>
              Agent
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
