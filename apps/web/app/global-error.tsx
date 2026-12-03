"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";

// Replaces the root layout, so no app CSS is loaded here — inline styles only.
export default function GlobalError({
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
    <html lang="zh-TW">
      <body style={{ margin: 0, background: "#f2f2f7", fontFamily: "system-ui, sans-serif" }}>
        <div role="alert" style={{ padding: "96px 32px", textAlign: "center", color: "#1c1c1e" }}>
          <p style={{ fontSize: 17, fontWeight: 700, margin: "0 0 8px" }}>發生未預期的錯誤</p>
          <p style={{ fontSize: 14, color: "#6e6e73", margin: "0 0 24px" }}>
            你的資料沒有受到影響，請再試一次。
          </p>
          <button
            type="button"
            onClick={() => (reset ? reset() : window.location.reload())}
            style={{
              minHeight: 44,
              padding: "0 24px",
              border: 0,
              borderRadius: 999,
              background: "#1c1c1e",
              color: "#fff",
              fontSize: 15,
              fontWeight: 600,
            }}
          >
            重試
          </button>
        </div>
      </body>
    </html>
  );
}
