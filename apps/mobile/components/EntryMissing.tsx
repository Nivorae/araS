import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
import { useFinanceStore } from "@/store/financeStore";
import { useFinanceActions } from "@/hooks/useFinanceActions";

/**
 * What an entry screen (detail, edit, transfer) shows while its entry isn't in
 * the store: a spinner until the entries have loaded, then a way out. A bare
 * spinner used to stay up forever for an entry that will never arrive — an old
 * link, or one deleted on the web.
 */
export function EntryMissing() {
  const router = useRouter();
  const { fetchAll } = useFinanceActions();
  const loaded = useFinanceStore((s) => s.lastFetchedAt !== null);
  const loading = useFinanceStore((s) => s.loading);
  const error = useFinanceStore((s) => s.error);

  if (loading || (!loaded && !error)) {
    return (
      <SafeAreaView style={[s.root, s.center]}>
        <ActivityIndicator color="#374254" />
      </SafeAreaView>
    );
  }

  // Opened straight from a link there may be nothing to go back to.
  const goBack = () => (router.canGoBack() ? router.back() : router.replace("/(app)/(tabs)"));
  // Never loaded at all: the entry may well exist, so offer a retry rather than
  // claiming it's gone.
  const loadFailed = !loaded && !!error;

  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        <TouchableOpacity
          onPress={goBack}
          style={s.iconBtn}
          accessibilityRole="button"
          accessibilityLabel="返回"
        >
          <ArrowLeft size={18} color="#1c1c1e" />
        </TouchableOpacity>
      </View>
      <View style={[s.body, s.center]}>
        <Text style={s.title}>{loadFailed ? "無法載入資料" : "找不到資產項目"}</Text>
        <Text style={s.detail}>{loadFailed ? error : "這筆資產可能已經刪除"}</Text>
        <TouchableOpacity
          style={s.button}
          onPress={loadFailed ? () => void fetchAll() : goBack}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <Text style={s.buttonText}>{loadFailed ? "重試" : "返回"}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f2f2f7" },
  center: { alignItems: "center", justifyContent: "center" },
  header: { paddingHorizontal: 16, paddingVertical: 12 },
  iconBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, gap: 12, paddingHorizontal: 32, paddingBottom: 64 },
  title: { fontSize: 17, fontWeight: "600", color: "#1c1c1e" },
  detail: { fontSize: 14, color: "#8e8e93", textAlign: "center" },
  button: {
    marginTop: 8,
    backgroundColor: "#1c1c1e",
    borderRadius: 100,
    paddingHorizontal: 28,
    paddingVertical: 12,
  },
  buttonText: { fontSize: 15, fontWeight: "600", color: "#ffffff" },
});
