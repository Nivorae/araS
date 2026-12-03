import { useEffect, useRef, useState } from "react";
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { BottomSheet } from "@/components/BottomSheet";
import { CONTENT_MAX_WIDTH, useResponsive } from "@/hooks/useResponsive";
import { useSheetBottomPadding } from "@/hooks/useSheetBottomPadding";

// ─── Pure-JS time picker (no native module → OTA-safe) ───────────────────────
// The sibling of DatePickerModal, same geometry and colours: two 5-row columns
// instead of three. Minutes step by 5 — a monthly reminder does not need
// minute-level precision, and 60 rows makes the column a scroll marathon.

const _TP_HOURS = Array.from({ length: 24 }, (_, i) => i);
const _TP_MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
const _TP_ROW_H = 44;
const _TP_VISIBLE_ROWS = 5;
// Rows above the selected one, so the selection sits in the middle of a column.
const _TP_CENTRE = Math.floor(_TP_VISIBLE_ROWS / 2);

/** Scroll offset that centres `index` in a 5-row column. */
const centredOffset = (index: number) => Math.max(0, index - _TP_CENTRE) * _TP_ROW_H;

/**
 * A stored minute isn't always a multiple of 5 (older versions saved any
 * value); snap it to the nearest row, or no row would read as selected.
 */
const snapMinute = (minute: number) => {
  const snapped = Math.round(minute / 5) * 5;
  return snapped === 60 ? 55 : snapped;
};

/** 07:05 —— 顯示與儲存都用兩位數，排序與比對才不會出錯。 */
export function formatTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function TimePickerModal({
  visible,
  hour,
  minute,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  hour: number;
  minute: number;
  onConfirm: (hour: number, minute: number) => void;
  onClose: () => void;
}) {
  const { isTablet } = useResponsive();
  const bottomPad = useSheetBottomPadding(24);
  const [h, setH] = useState(hour);
  const [m, setM] = useState(minute);
  const hourList = useRef<FlatList<number>>(null);
  const minuteList = useRef<FlatList<number>>(null);

  useEffect(() => {
    if (!visible) return;
    const snapped = snapMinute(minute);
    setH(hour);
    setM(snapped);
    // initialScrollIndex only applies when a column mounts. A picker reopened
    // while its columns are still mounted (before the close animation ended)
    // kept the old scroll position, with the selection out of view.
    hourList.current?.scrollToOffset({ offset: centredOffset(hour), animated: false });
    minuteList.current?.scrollToOffset({
      offset: centredOffset(_TP_MINUTES.indexOf(snapped)),
      animated: false,
    });
  }, [visible, hour, minute]);

  const getItemLayout = (_: unknown, index: number) => ({
    length: _TP_ROW_H,
    offset: _TP_ROW_H * index,
    index,
  });
  const hourIndex = Math.max(0, h - _TP_CENTRE);
  const minuteIndex = Math.max(0, _TP_MINUTES.indexOf(m) - _TP_CENTRE);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      sheetStyle={[tpS.sheet, { paddingBottom: bottomPad }, isTablet && tpS.sheetTablet]}
    >
      <View style={tpS.header}>
        <TouchableOpacity onPress={onClose} style={tpS.headerBtn} accessibilityRole="button">
          <Text style={tpS.cancel}>取消</Text>
        </TouchableOpacity>
        <Text style={tpS.title} accessibilityRole="header">
          選擇提醒時間
        </Text>
        <TouchableOpacity
          onPress={() => {
            onConfirm(h, m);
            onClose();
          }}
          style={tpS.headerBtn}
          accessibilityRole="button"
        >
          <Text style={tpS.done}>完成</Text>
        </TouchableOpacity>
      </View>
      <View style={tpS.cols}>
        <FlatList
          ref={hourList}
          style={tpS.col}
          data={_TP_HOURS}
          keyExtractor={(item) => `h${item}`}
          showsVerticalScrollIndicator={false}
          getItemLayout={getItemLayout}
          initialScrollIndex={hourIndex}
          accessibilityRole="radiogroup"
          renderItem={({ item }) => (
            <TouchableOpacity
              style={tpS.itemRow}
              onPress={() => setH(item)}
              accessibilityRole="radio"
              accessibilityState={{ selected: item === h }}
            >
              <Text style={[tpS.item, item === h && tpS.active]}>
                {String(item).padStart(2, "0")} 時
              </Text>
            </TouchableOpacity>
          )}
        />
        <FlatList
          ref={minuteList}
          style={tpS.col}
          data={_TP_MINUTES}
          keyExtractor={(item) => `m${item}`}
          showsVerticalScrollIndicator={false}
          getItemLayout={getItemLayout}
          initialScrollIndex={minuteIndex}
          accessibilityRole="radiogroup"
          renderItem={({ item }) => (
            <TouchableOpacity
              style={tpS.itemRow}
              onPress={() => setM(item)}
              accessibilityRole="radio"
              accessibilityState={{ selected: item === m }}
            >
              <Text style={[tpS.item, item === m && tpS.active]}>
                {String(item).padStart(2, "0")} 分
              </Text>
            </TouchableOpacity>
          )}
        />
      </View>
    </BottomSheet>
  );
}

const tpS = StyleSheet.create({
  sheetTablet: { width: CONTENT_MAX_WIDTH, alignSelf: "center" },
  sheet: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  // The header's height now comes from the 44pt buttons rather than its own
  // vertical padding, so 取消 / 完成 get a full-height touch target.
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#e5e5ea",
  },
  headerBtn: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: "center" },
  title: { fontSize: 15, fontWeight: "600", color: "#1c1c1e" },
  cancel: { fontSize: 16, color: "#8e8e93" },
  done: { fontSize: 16, fontWeight: "600", color: "#374254" },
  cols: { flexDirection: "row", height: _TP_ROW_H * _TP_VISIBLE_ROWS },
  col: { flex: 1 },
  itemRow: { height: _TP_ROW_H, alignItems: "center", justifyContent: "center" },
  item: { fontSize: 16, color: "#8e8e93" },
  active: { fontSize: 18, fontWeight: "700", color: "#1c1c1e" },
});
