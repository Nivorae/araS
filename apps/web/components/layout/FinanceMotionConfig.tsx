"use client";

import type { ReactNode } from "react";
import { MotionConfig } from "motion/react";

/**
 * Honours the OS "reduce motion" setting for every motion component in the
 * app (card stack, detail page, insurance deck), as the landing page already
 * does: transforms and layout animations are skipped, fades stay.
 */
export function FinanceMotionConfig({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
