import { ClerkProvider } from "@clerk/nextjs";
import { zhTW } from "@clerk/localizations";

// Clerk is provided here rather than in the root layout, so the public pages
// (/, /about, /privacy, /support, /terms) ship none of its JavaScript and make
// no requests to Clerk. Everything that needs it — the finance app, sign-in,
// sign-up and /welcome, which leads to them — sits under this one provider, so
// moving between those pages never reloads Clerk.
//
// Server-side auth doesn't depend on this: middleware.ts still runs on every
// route, which is what auth() in the Route Handlers relies on.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <ClerkProvider localization={zhTW}>{children}</ClerkProvider>;
}
