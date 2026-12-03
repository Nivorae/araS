import { SignIn } from "@clerk/nextjs";
import { AuthShell } from "@/components/auth-shell";

// Clerk's hosted <SignIn> renders the OAuth buttons with each provider's
// official branding. A hand-built "Continue with Google" button (custom 4-colour
// logo, our own copy) both breaks Google's OAuth branding rules and reads to
// Safe Browsing's classifier as a credential-phishing page on an unfamiliar
// domain — which is what got arasasset.com flagged as "deceptive".
export default function SignInPage() {
  return (
    <AuthShell tagline="登入 araS 個人資產管理工具">
      <SignIn />
    </AuthShell>
  );
}
