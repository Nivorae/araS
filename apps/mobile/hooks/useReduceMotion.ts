import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

// iOS "Reduce Motion", shared by every RN `Animated` animation (Reanimated's
// layout animations already honour it on their own). One module-level
// subscription instead of one per component, and it follows the setting live:
// Reanimated's useReducedMotion() is read once at startup and never updates.
let reduceMotion = false;
let started = false;
const listeners = new Set<() => void>();

function update(enabled: boolean) {
  if (enabled === reduceMotion) return;
  reduceMotion = enabled;
  listeners.forEach((listener) => listener());
}

function start() {
  if (started) return;
  started = true;
  AccessibilityInfo.addEventListener("reduceMotionChanged", update);
  AccessibilityInfo.isReduceMotionEnabled().then(update, () => {});
}

// Kick off the first read at import time, so the answer is usually in before the
// first animation asks for it.
start();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => reduceMotion;

/** Current setting, for code that starts animations outside render. */
export function isReduceMotionEnabled(): boolean {
  return reduceMotion;
}

/** True while iOS Reduce Motion is on: jump to the end state instead of animating. */
export function useReduceMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
