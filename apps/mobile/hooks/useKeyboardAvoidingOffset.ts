import { useCallback, useRef, useState } from "react";
import type { View } from "react-native";

/**
 * KeyboardAvoidingView compares its own frame, measured from its parent, with
 * the keyboard's position on screen — so it is only right when that parent
 * starts at the top of the window. In demo mode the banner above the stack
 * pushes every screen down, and the keyboard covered that much of the form.
 *
 * Put `ref` and `onLayout` on the KeyboardAvoidingView's parent and pass
 * `offset` as its `keyboardVerticalOffset` (0 outside demo mode).
 */
export function useKeyboardAvoidingOffset() {
  const ref = useRef<View>(null);
  const [offset, setOffset] = useState(0);
  const onLayout = useCallback(() => {
    ref.current?.measureInWindow((_x, y) => {
      setOffset((prev) => (Math.abs(prev - y) > 0.5 ? y : prev));
    });
  }, []);
  return { ref, onLayout, offset };
}
