import { useCallback, useRef } from "react";
import { Alert } from "react-native";
import { useNavigation } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";

/** Asks before throwing edits away. 捨棄 runs `onDiscard`; 繼續編輯 stays put. */
export function confirmDiscardChanges(onDiscard: () => void): void {
  Alert.alert("捨棄變更？", "尚未儲存的內容將會遺失。", [
    { text: "繼續編輯", style: "cancel" },
    { text: "捨棄", style: "destructive", onPress: onDiscard },
  ]);
}

/**
 * Full-screen forms: while `dirty`, every way off the screen — the in-screen
 * back button (router.back()), the iOS edge swipe — asks first.
 *
 * Returns `allowLeave`: call it right before navigating away after a successful
 * save, so that navigation goes through without the prompt even though the
 * form still holds the (now saved) edits.
 */
export function useConfirmDiscardOnLeave(dirty: boolean): () => void {
  const navigation = useNavigation();
  const allowed = useRef(false);
  usePreventRemove(dirty, ({ data }) => {
    // Re-dispatching the intercepted action doesn't ask this screen again.
    if (allowed.current) navigation.dispatch(data.action);
    else confirmDiscardChanges(() => navigation.dispatch(data.action));
  });
  return useCallback(() => {
    allowed.current = true;
  }, []);
}
