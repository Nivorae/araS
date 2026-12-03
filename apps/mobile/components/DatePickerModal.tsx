import { useEffect, useRef, useState } from "react";
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { BottomSheet } from "@/components/BottomSheet";
import { CONTENT_MAX_WIDTH, useResponsive } from "@/hooks/useResponsive";
import { useSheetBottomPadding } from "@/hooks/useSheetBottomPadding";

// ─── Pure-JS date picker (no native module → OTA-safe) ───────────────────────
// Replaces @react-native-community/datetimepicker. Year range spans all past
// years (down to 1950) up to next year so historical records can be dated.

const _YEAR_NOW = new Date().getFullYear();
const _DP_YEAR_MIN = 1950;
const _DP_YEARS = Array.from(
  { length: _YEAR_NOW + 1 - _DP_YEAR_MIN + 1 },
  (_, i) => _DP_YEAR_MIN + i
);
const _DP_MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const _DP_ROW_H = 44;
const _DP_VISIBLE_ROWS = 5;
// Rows above the selected one, so the selection sits in the middle of a column.
const _DP_CENTRE = Math.floor(_DP_VISIBLE_ROWS / 2);

/** Scroll offset that centres `index` in a 5-row column. */
const centredOffset = (index: number) => Math.max(0, index - _DP_CENTRE) * _DP_ROW_H;

export function DatePickerModal({
  visible,
  date,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  date: Date;
  onConfirm: (d: Date) => void;
  onClose: () => void;
}) {
  const { isTablet } = useResponsive();
  const bottomPad = useSheetBottomPadding(24);
  const [y, setY] = useState(date.getFullYear());
  const [m, setM] = useState(date.getMonth() + 1);
  const [d, setD] = useState(date.getDate());
  const yearList = useRef<FlatList<number>>(null);
  const monthList = useRef<FlatList<number>>(null);
  const dayList = useRef<FlatList<number>>(null);

  // Keyed on the timestamp, not the Date: every caller builds a new Date each
  // render, so any re-render of the screen behind (a data refresh) reset the
  // selection back to the prop while the picker was open.
  const dateTime = date.getTime();
  useEffect(() => {
    if (!visible) return;
    const target = new Date(dateTime);
    const ty = target.getFullYear();
    const tm = target.getMonth() + 1;
    const td = target.getDate();
    setY(ty);
    setM(tm);
    setD(td);
    // initialScrollIndex only applies when a column mounts. A picker reopened
    // while its columns are still mounted (before the close animation ended)
    // kept the old scroll position, with the selection out of view.
    yearList.current?.scrollToOffset({
      offset: centredOffset(_DP_YEARS.indexOf(ty)),
      animated: false,
    });
    monthList.current?.scrollToOffset({ offset: centredOffset(tm - 1), animated: false });
    dayList.current?.scrollToOffset({ offset: centredOffset(td - 1), animated: false });
  }, [visible, dateTime]);

  const daysInMonth = new Date(y, m, 0).getDate();
  const pickerDays = Array.from({ length: daysInMonth }, (_, i) => i + 1);
  const clampedDay = Math.min(d, daysInMonth);

  // Centre the selected value in each 5-row column.
  const getItemLayout = (_: unknown, index: number) => ({
    length: _DP_ROW_H,
    offset: _DP_ROW_H * index,
    index,
  });
  const yearIndex = Math.max(0, _DP_YEARS.indexOf(y) - _DP_CENTRE);
  const monthIndex = Math.max(0, m - 1 - _DP_CENTRE);
  const dayIndex = Math.max(0, clampedDay - 1 - _DP_CENTRE);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      sheetStyle={[dpS.sheet, { paddingBottom: bottomPad }, isTablet && dpS.sheetTablet]}
    >
      <View style={dpS.header}>
        <TouchableOpacity onPress={onClose} style={dpS.headerBtn} accessibilityRole="button">
          <Text style={dpS.cancel}>取消</Text>
        </TouchableOpacity>
        <Text style={dpS.title} accessibilityRole="header">
          選擇日期
        </Text>
        <TouchableOpacity
          onPress={() => {
            onConfirm(new Date(y, m - 1, clampedDay));
            onClose();
          }}
          style={dpS.headerBtn}
          accessibilityRole="button"
        >
          <Text style={dpS.done}>完成</Text>
        </TouchableOpacity>
      </View>
      <View style={dpS.cols}>
        <FlatList
          ref={yearList}
          style={dpS.col}
          data={_DP_YEARS}
          keyExtractor={(item) => `y${item}`}
          showsVerticalScrollIndicator={false}
          getItemLayout={getItemLayout}
          initialScrollIndex={yearIndex}
          accessibilityRole="radiogroup"
          renderItem={({ item }) => (
            <TouchableOpacity
              style={dpS.itemRow}
              onPress={() => setY(item)}
              accessibilityRole="radio"
              accessibilityState={{ selected: item === y }}
            >
              <Text style={[dpS.item, item === y && dpS.active]}>{item}年</Text>
            </TouchableOpacity>
          )}
        />
        <FlatList
          ref={monthList}
          style={dpS.col}
          data={_DP_MONTHS}
          keyExtractor={(item) => `m${item}`}
          showsVerticalScrollIndicator={false}
          getItemLayout={getItemLayout}
          initialScrollIndex={monthIndex}
          accessibilityRole="radiogroup"
          renderItem={({ item }) => (
            <TouchableOpacity
              style={dpS.itemRow}
              onPress={() => setM(item)}
              accessibilityRole="radio"
              accessibilityState={{ selected: item === m }}
            >
              <Text style={[dpS.item, item === m && dpS.active]}>
                {String(item).padStart(2, "0")}月
              </Text>
            </TouchableOpacity>
          )}
        />
        <FlatList
          ref={dayList}
          style={dpS.col}
          data={pickerDays}
          keyExtractor={(item) => `d${item}`}
          showsVerticalScrollIndicator={false}
          getItemLayout={getItemLayout}
          initialScrollIndex={dayIndex}
          accessibilityRole="radiogroup"
          renderItem={({ item }) => (
            <TouchableOpacity
              style={dpS.itemRow}
              onPress={() => setD(item)}
              accessibilityRole="radio"
              accessibilityState={{ selected: item === clampedDay }}
            >
              <Text style={[dpS.item, item === clampedDay && dpS.active]}>
                {String(item).padStart(2, "0")}日
              </Text>
            </TouchableOpacity>
          )}
        />
      </View>
    </BottomSheet>
  );
}

const dpS = StyleSheet.create({
  // A full-bleed bottom sheet becomes a 1024pt-wide slab on an iPad; capping
  // and centring it keeps it sheet-shaped.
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
  cols: { flexDirection: "row", height: _DP_ROW_H * _DP_VISIBLE_ROWS },
  col: { flex: 1 },
  itemRow: { height: _DP_ROW_H, alignItems: "center", justifyContent: "center" },
  item: { fontSize: 16, color: "#8e8e93" },
  active: { fontSize: 18, fontWeight: "700", color: "#1c1c1e" },
});
