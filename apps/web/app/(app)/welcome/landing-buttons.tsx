"use client";

import Link from "next/link";
import { useState, type MouseEvent } from "react";
import styles from "./landing-buttons.module.css";

function Sheen() {
  return (
    <span
      aria-hidden
      style={{
        position: "absolute",
        inset: 0,
        borderRadius: "inherit",
        background:
          "linear-gradient(128deg, rgba(255,255,255,0.40) 0%, rgba(255,255,255,0.15) 30%, transparent 55%)",
        pointerEvents: "none",
      }}
    />
  );
}

const BUTTONS = [
  {
    href: "/sign-in",
    label: "登入",
    loadingLabel: "登入中",
    style: {
      minWidth: 200,
      padding: "14px 40px",
      borderRadius: 100,
      fontSize: 15,
      fontWeight: 600,
      color: "#fff",
      background: "linear-gradient(160deg, rgba(55,66,84,0.92) 0%, rgba(30,40,54,0.96) 100%)",
      border: "1.5px solid rgba(90,100,120,0.5)",
      backdropFilter: "blur(20px)",
      WebkitBackdropFilter: "blur(20px)",
      boxShadow: [
        "0 10px 32px rgba(0,0,0,0.18)",
        "0 3px 8px rgba(0,0,0,0.10)",
        "inset 0 2px 3px rgba(255,255,255,0.18)",
        "inset 0 -1px 2px rgba(0,0,0,0.20)",
      ].join(", "),
    },
  },
  {
    href: "/sign-up",
    label: "註冊",
    loadingLabel: "註冊中",
    style: {
      minWidth: 200,
      padding: "14px 40px",
      borderRadius: 100,
      fontSize: 15,
      fontWeight: 600,
      color: "#374254",
      background:
        "linear-gradient(160deg, rgba(255,255,255,0.96) 0%, rgba(245,245,248,0.88) 40%, rgba(238,238,244,0.82) 65%, rgba(248,248,252,0.90) 100%)",
      border: "1.5px solid rgba(190,190,200,0.70)",
      backdropFilter: "blur(20px)",
      WebkitBackdropFilter: "blur(20px)",
      boxShadow: [
        "0 10px 32px rgba(0,0,0,0.12)",
        "0 3px 8px rgba(0,0,0,0.08)",
        "inset 0 2px 3px rgba(255,255,255,1)",
        "inset 2px 0 3px rgba(255,255,255,0.80)",
        "inset 0 -2px 4px rgba(180,180,190,0.25)",
      ].join(", "),
    },
  },
  {
    href: "/assets",
    label: "訪客",
    loadingLabel: "進入中",
    style: {
      minWidth: 160,
      padding: "11px 40px",
      borderRadius: 100,
      fontSize: 14,
      fontWeight: 500,
      // #8e8e93 measured 3.3:1 here; this is the body grey used elsewhere (5.3:1).
      color: "#6b6b70",
      background:
        "linear-gradient(160deg, rgba(255,255,255,0.60) 0%, rgba(245,245,248,0.45) 65%, rgba(238,238,244,0.40) 100%)",
      border: "1.5px solid rgba(180,180,190,0.40)",
      backdropFilter: "blur(20px)",
      WebkitBackdropFilter: "blur(20px)",
      boxShadow: ["0 4px 14px rgba(0,0,0,0.07)", "inset 0 1px 2px rgba(255,255,255,0.80)"].join(
        ", "
      ),
    },
  },
] as const;

// Real links rather than buttons that call router.push: they can be opened in
// a new tab, Next.js prefetches them, and assistive tech announces them as links.
export function LandingButtons() {
  // The link being followed: it shows a spinner, and further taps are ignored
  // until the next page takes over (it unmounts this one).
  const [activeHref, setActiveHref] = useState<string | null>(null);

  function handleClick(e: MouseEvent<HTMLAnchorElement>, href: string) {
    if (activeHref) {
      e.preventDefault();
      return;
    }
    // A modified click opens a new tab and leaves this page where it is.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    setActiveHref(href);
  }

  return (
    <div className="flex flex-col items-center" style={{ gap: 12 }}>
      {BUTTONS.map((btn) => {
        const isActive = activeHref === btn.href;
        const isDisabled = activeHref !== null;

        return (
          <Link
            key={btn.href}
            href={btn.href}
            onClick={(e) => handleClick(e, btn.href)}
            aria-disabled={isDisabled || undefined}
            className="relative flex items-center justify-center overflow-hidden transition-opacity hover:opacity-80 focus-visible:ring-2 focus-visible:ring-[#374254]/60 focus-visible:ring-offset-2 focus-visible:outline-none aria-disabled:pointer-events-none"
            style={{
              ...btn.style,
              opacity: isActive ? 0.7 : isDisabled ? 0.5 : 1,
              cursor: isDisabled ? "not-allowed" : "pointer",
            }}
          >
            <Sheen />
            {isActive ? <span className={styles.spinner} aria-hidden /> : btn.label}
            {isActive && <span className="sr-only">{btn.loadingLabel}</span>}
          </Link>
        );
      })}
    </div>
  );
}
