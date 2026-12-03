"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";

// Route-level boundary for the signed-in app: a render error in one screen
// keeps the layout (and bottom nav) and offers a retry, instead of falling
// through to the bare global error page. Installed as a PWA there is no
// browser reload button, so the retry has to be on the page.
export default function FinanceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <div
      role="alert"
      className="flex min-h-[60dvh] flex-col items-center justify-center gap-4 px-8 text-center"
    >
      <p className="text-[17px] font-bold text-[#1c1c1e]">畫面發生錯誤</p>
      <p className="text-[14px] text-[#6e6e73]">你的資料沒有受到影響，請再試一次。</p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={reset}
          className="min-h-11 rounded-full bg-[#1c1c1e] px-6 text-[15px] font-semibold text-white active:opacity-70"
        >
          重試
        </button>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-11 rounded-full bg-white px-6 text-[15px] font-semibold text-[#1c1c1e] active:opacity-70"
        >
          重新載入
        </button>
      </div>
    </div>
  );
}
