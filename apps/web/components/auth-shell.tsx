import Image from "next/image";

/**
 * The page around Clerk's sign-in and sign-up cards. The araS wordmark above
 * the card keeps the page unambiguously ours: a bare credential form on an
 * unfamiliar domain is what Safe Browsing's classifier flags as phishing.
 */
export function AuthShell({ tagline, children }: { tagline: string; children: React.ReactNode }) {
  return (
    <main className="bg-surface flex min-h-screen flex-col items-center justify-center gap-6 px-6 py-12">
      <div className="flex flex-col items-center gap-2">
        {/* alt="" because the brand name is the text right below it. */}
        <Image
          src="/icons/app-icon.png"
          alt=""
          width={64}
          height={64}
          style={{ borderRadius: 16 }}
          priority
        />
        <p className="text-lg font-bold tracking-tight text-[#1c1c1e]">araS</p>
        <p className="text-sm text-[#8e8e93]">{tagline}</p>
      </div>
      {children}
    </main>
  );
}
