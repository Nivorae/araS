import { SignUp } from "@clerk/nextjs";
import { AuthShell } from "@/components/auth-shell";

export default function SignUpPage() {
  return (
    <AuthShell tagline="註冊 araS 個人資產管理工具">
      <SignUp />
    </AuthShell>
  );
}
