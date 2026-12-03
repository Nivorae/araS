import { useCallback, useEffect, useRef } from "react";
import { AppState, StyleSheet, View } from "react-native";
import {
  RELOCK_AFTER_MS,
  authenticate,
  getLockAvailability,
  hasDeviceAuthentication,
  isAppLockEnabled,
  isAppLockEnabledNow,
  isAuthenticating,
} from "@/lib/appLock";
import { LockScreen } from "@/components/LockScreen";
import { useAppLockStore } from "@/store/appLockStore";

/**
 * 設定頁開啟「生物辨識解鎖」後，冷啟動、以及在背景待超過 RELOCK_AFTER_MS 再回來
 * 時，蓋一層鎖定畫面在登入後的所有頁面上。
 *
 * 底下的畫面保持 mount（不是改 render 別的東西）：解鎖後回到原本的頁面與捲動
 * 位置，資料也已經在背景載好。但鎖定時要對 VoiceOver 藏起來 —— 否則滑過鎖定
 * 卡片就能聽到、甚至點到底下的餘額。
 *
 * 開著的 Modal 是另一個原生視窗，這層蓋不到 —— 所以 App 裡的 Modal 一律用
 * components/Modal.tsx，它在 Modal 裡也畫一層 LockScreen。
 *
 * 開著解鎖時，App 一進入 inactive／background 就先蓋上隱私遮罩（covered）：iOS
 * 在 App 離開前景時拍 App Switcher 的縮圖，不蓋的話，拿著手機的人不用 Face ID
 * 就看得到最後一頁的餘額。回到前景再依離開多久決定掀開或鎖定。
 *
 * iOS 跳出 Face ID 視窗本身就會讓 App 進入 inactive：那時不蓋遮罩
 * （isAuthenticating），離開時間也只在 `background` 才記 —— 若也算進去，解鎖完
 * 馬上又會被鎖回去。
 */
export function AppLockGate({ children }: { children: React.ReactNode }) {
  const setLock = useAppLockStore((st) => st.set);
  const locked = useAppLockStore((st) => st.status !== "unlocked");
  const prompting = useRef(false);
  const backgroundedAt = useRef<number | null>(null);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    try {
      // 手機已經沒有任何解鎖方式（關掉了密碼）時驗證必定失敗，畫面上的「解鎖」
      // 永遠按不開 —— 那就不再擋著。
      if ((await authenticate()) || !(await hasDeviceAuthentication())) {
        setLock({ status: "unlocked" });
      }
    } finally {
      prompting.current = false;
    }
  }, [setLock]);

  const lock = useCallback(async () => {
    // 開關可能在上鎖之後被關掉，或手機的密碼（連帶生物辨識）被移除 —— 那時就不該
    // 把人鎖在外面。
    if (!(await isAppLockEnabled()) || !(await hasDeviceAuthentication())) {
      setLock({ status: "unlocked" });
      return;
    }
    const availability = await getLockAvailability().catch(() => null);
    if (availability?.ok) setLock({ label: availability.label });
    setLock({ status: "locked" });
    void unlock();
  }, [setLock, unlock]);

  // 冷啟動。登出時這個元件卸載，狀態歸回 unlocked，未登入畫面的 Modal 才不會被鎖。
  useEffect(() => {
    setLock({ status: "checking", covered: false, unlock: () => void unlock() });
    void lock();
    return () => setLock({ status: "unlocked", covered: false, unlock: () => {} });
  }, [setLock, lock, unlock]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "inactive" || next === "background") {
        // 必須同步決定：等 AsyncStorage 回來，App Switcher 的縮圖可能已經拍完了。
        if (isAppLockEnabledNow() && !isAuthenticating()) setLock({ covered: true });
        if (next === "background") backgroundedAt.current = Date.now();
        return;
      }
      if (next !== "active") return;
      const away = backgroundedAt.current === null ? 0 : Date.now() - backgroundedAt.current;
      backgroundedAt.current = null;
      if (away >= RELOCK_AFTER_MS) {
        // 先換成鎖定畫面、同一次更新再拿掉遮罩，中間不露出任何一幀餘額。lock()
        // 接著重新確認開關與手機狀態，再跳出 Face ID。
        setLock(isAppLockEnabledNow() ? { status: "locked", covered: false } : { covered: false });
        void lock();
        return;
      }
      setLock({ covered: false });
    });
    return () => sub.remove();
  }, [lock, setLock]);

  return (
    <View style={s.root}>
      {/* collapsable={false}：解鎖時這層沒有任何視覺屬性，會被 Fabric 攤平，鎖定時
          又長回來 —— 底下整棵畫面樹每次上鎖都要被搬一次家。 */}
      <View
        style={s.root}
        collapsable={false}
        accessibilityElementsHidden={locked}
        importantForAccessibility={locked ? "no-hide-descendants" : "auto"}
      >
        {children}
      </View>
      <LockScreen />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
});
