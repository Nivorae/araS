import { useEffect, useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { InsuranceForm } from "@/components/InsuranceForm";
import { useIsPremium } from "@/hooks/useIsPremium";
import { PAYWALL_SOURCES } from "@/lib/analytics";

export default function NewInsuranceScreen() {
  const router = useRouter();
  const { isPremium, loading } = useIsPremium();
  // Adding a policy is Premium, and every way in (home's 保險 card, 新增資產,
  // the overview's +) lands here — so a known-free user gets the paywall
  // instead of an empty form, not after filling it in. Decided once, on
  // arrival: a later background refresh mustn't swap a half-filled form for
  // the paywall. The form's submit-time check stays as the backstop, and the
  // server as the authority.
  const [blocked] = useState(() => !loading && !isPremium);

  useEffect(() => {
    if (blocked) router.replace(`/paywall?source=${PAYWALL_SOURCES.INSURANCE_FORM}`);
  }, [blocked, router]);

  if (blocked) return <View style={{ flex: 1, backgroundColor: "#f2f2f7" }} />;

  return (
    <InsuranceForm
      isEdit={false}
      onBack={() => router.back()}
      onSaved={() => router.navigate("/(app)/(tabs)")}
    />
  );
}
