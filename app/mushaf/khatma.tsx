import React, { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { AppHeader, AppScreen } from "../../components/ui";
import { palette, radius } from "../../lib/theme";
import { toArabicDigits, TOTAL_PAGES } from "../../lib/quran-data";
import {
  loadMushafState,
  newPlanId,
  planDayIndex,
  planPortion,
  planProgress,
  saveMushafState,
  type KhatmaPlan,
  type MushafState,
} from "../../lib/mushaf-store";

const DAY_PRESETS = [30, 60, 90, 180];

export default function KhatmaScreen() {
  const router = useRouter();
  const [state, setState] = useState<MushafState | null>(null);
  const [days, setDays] = useState(30);
  const [name, setName] = useState("");

  useEffect(() => {
    let mounted = true;
    void loadMushafState().then((s) => {
      if (mounted) setState(s);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const persist = (next: MushafState) => {
    setState(next);
    void saveMushafState(next);
  };

  const createPlan = () => {
    if (!state) return;
    const plan: KhatmaPlan = {
      id: newPlanId(),
      name: name.trim() || `ختمة ${toArabicDigits(days)} يومًا`,
      totalPages: TOTAL_PAGES,
      days,
      createdAt: Date.now(),
      donePages: [],
    };
    persist({ ...state, plans: [plan, ...state.plans], activePlanId: plan.id });
    setName("");
  };

  const togglePage = (plan: KhatmaPlan, page: number) => {
    if (!state) return;
    const done = plan.donePages.includes(page);
    const plans = state.plans.map((p) =>
      p.id === plan.id ? { ...p, donePages: done ? p.donePages.filter((x) => x !== page) : [...p.donePages, page].sort((a, b) => a - b) } : p,
    );
    persist({ ...state, plans });
  };

  const removePlan = (plan: KhatmaPlan) => {
    if (!state) return;
    const doRemove = () => {
      const plans = state.plans.filter((p) => p.id !== plan.id);
      persist({ ...state, plans, activePlanId: state.activePlanId === plan.id ? (plans[0]?.id ?? null) : state.activePlanId });
    };
    if (typeof Alert.alert === "function") {
      Alert.alert("حذف الخطة", `هل تريد حذف «${plan.name}»؟`, [
        { text: "إلغاء", style: "cancel" },
        { text: "حذف", style: "destructive", onPress: doRemove },
      ]);
    } else {
      doRemove();
    }
  };

  return (
    <AppScreen>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backBtn} accessibilityLabel="رجوع">
            <MaterialCommunityIcons name="arrow-right" size={20} color={palette.greenDark} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <AppHeader eyebrow="المصحف" title="خطط الختمة" subtitle="وزّع صفحات المصحف على أيامك وتابع ما أتممت." />
          </View>
        </View>

        {(state?.plans ?? []).map((plan) => {
          const progress = planProgress(plan);
          const dayIndex = planDayIndex(plan);
          const portion = planPortion(plan, dayIndex);
          const isActive = state?.activePlanId === plan.id;
          const daysDone = new Set(
            Array.from({ length: plan.days }, (_, d) => d).filter((d) => {
              const p = planPortion(plan, d);
              for (let page = p.from; page <= p.to; page++) if (!plan.donePages.includes(page)) return false;
              return true;
            }),
          );
          return (
            <View key={plan.id} style={[styles.planCard, isActive && styles.planCardActive]}>
              <View style={styles.planHead}>
                <View style={{ flex: 1, alignItems: "flex-end" }}>
                  <Text style={styles.planName}>{plan.name}</Text>
                  <Text style={styles.planSub}>
                    {toArabicDigits(plan.days)} يومًا · {toArabicDigits(progress.done)} من {toArabicDigits(progress.total)} صفحة · {toArabicDigits(progress.pct)}٪
                  </Text>
                </View>
                <Pressable onPress={() => removePlan(plan)} hitSlop={8} accessibilityLabel="حذف الخطة">
                  <MaterialCommunityIcons name="trash-can-outline" size={19} color={palette.muted} />
                </Pressable>
              </View>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${Math.max(2, progress.pct)}%` }]} />
              </View>
              {!isActive ? (
                <Pressable onPress={() => state && persist({ ...state, activePlanId: plan.id })} style={styles.activateBtn}>
                  <Text style={styles.activateText}>اجعلها الخطة النشطة</Text>
                </Pressable>
              ) : null}
              <Text style={styles.portionTitle}>
                ورد اليوم ({toArabicDigits(dayIndex + 1)} من {toArabicDigits(plan.days)}): صفحة {toArabicDigits(portion.from)} - {toArabicDigits(portion.to)}
              </Text>
              <View style={styles.portionRow}>
                {Array.from({ length: portion.to - portion.from + 1 }, (_, i) => portion.from + i).map((page) => {
                  const done = plan.donePages.includes(page);
                  return (
                    <Pressable key={page} onPress={() => togglePage(plan, page)} style={[styles.pageChip, done && styles.pageChipDone]}>
                      <Text style={[styles.pageChipText, done && styles.pageChipTextDone]}>{toArabicDigits(page)}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Pressable
                onPress={() => router.push({ pathname: "/mushaf/page", params: { page: String(portion.from), highlight: "" } })}
                style={({ pressed }) => [styles.readBtn, pressed && { opacity: 0.85 }]}
              >
                <MaterialCommunityIcons name="book-open-page-variant-outline" size={18} color={palette.white} />
                <Text style={styles.readBtnText}>اقرأ ورد اليوم</Text>
              </Pressable>
              <Text style={styles.daysLine}>أيام مكتملة: {toArabicDigits(daysDone.size)} من {toArabicDigits(plan.days)}</Text>
            </View>
          );
        })}

        <View style={styles.createCard}>
          <Text style={styles.createTitle}>خطة جديدة</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="اسم الخطة (اختياري)، مثال: ختمة رمضان"
            placeholderTextColor={palette.muted}
            style={styles.nameInput}
            textAlign="right"
          />
          <Text style={styles.createSub}>المدة:</Text>
          <View style={styles.presetsRow}>
            {DAY_PRESETS.map((d) => (
              <Pressable key={d} onPress={() => setDays(d)} style={[styles.presetPill, days === d && styles.presetPillActive]}>
                <Text style={[styles.presetText, days === d && styles.presetTextActive]}>{toArabicDigits(d)} يومًا</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.customRow}>
            <Text style={styles.createSub}>أو عدد أيام مخصص:</Text>
            <TextInput
              defaultValue="30"
              keyboardType="number-pad"
              onChangeText={(v) => {
                const n = parseInt(v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))), 10);
                if (!Number.isNaN(n) && n > 0 && n <= 604) setDays(n);
              }}
              style={styles.daysInput}
              textAlign="center"
            />
          </View>
          <Text style={styles.createHint}>
            {toArabicDigits(Math.ceil(TOTAL_PAGES / days))} صفحة تقريبًا في اليوم · {toArabicDigits(TOTAL_PAGES)} صفحة في الختمة الكاملة
          </Text>
          <Pressable onPress={createPlan} style={({ pressed }) => [styles.createBtn, pressed && { opacity: 0.85 }]}>
            <MaterialCommunityIcons name="flag-plus-outline" size={18} color={palette.white} />
            <Text style={styles.createBtnText}>إنشاء الخطة</Text>
          </Pressable>
        </View>
      </ScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 30 },
  headerRow: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 8, paddingLeft: 8 },
  backBtn: { marginTop: 4, width: 34, height: 34, borderRadius: 17, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, alignItems: "center", justifyContent: "center" },
  planCard: { marginHorizontal: 18, marginTop: 10, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card, padding: 14 },
  planCardActive: { borderColor: palette.gold, backgroundColor: "#FBF6E7" },
  planHead: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 10 },
  planName: { color: palette.ink, fontSize: 15, fontWeight: "900" },
  planSub: { color: palette.muted, fontSize: 11.5, marginTop: 3 },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: "#E7E2D4", marginTop: 10, overflow: "hidden" },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: palette.green },
  activateBtn: { marginTop: 8, alignSelf: "flex-end" },
  activateText: { color: palette.green, fontSize: 12, fontWeight: "800" },
  portionTitle: { color: palette.greenDark, fontSize: 12.5, fontWeight: "900", textAlign: "right", marginTop: 12 },
  portionRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 6, marginTop: 8 },
  pageChip: { minWidth: 40, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 10, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, alignItems: "center" },
  pageChipDone: { backgroundColor: palette.greenDark, borderColor: palette.greenDark },
  pageChipText: { color: palette.ink, fontSize: 12, fontWeight: "800" },
  pageChipTextDone: { color: palette.white },
  readBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: palette.greenDark, borderRadius: radius.card, paddingVertical: 11, marginTop: 12 },
  readBtnText: { color: palette.white, fontSize: 13, fontWeight: "900" },
  daysLine: { color: palette.muted, fontSize: 11, textAlign: "right", marginTop: 8 },
  createCard: { marginHorizontal: 18, marginTop: 14, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card, padding: 14 },
  createTitle: { color: palette.ink, fontSize: 15, fontWeight: "900", textAlign: "right" },
  nameInput: { marginTop: 10, backgroundColor: palette.background, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, color: palette.ink },
  createSub: { color: palette.muted, fontSize: 12, fontWeight: "800", textAlign: "right", marginTop: 10 },
  presetsRow: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, marginTop: 8 },
  presetPill: { borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: palette.background, borderWidth: 1, borderColor: palette.border },
  presetPillActive: { backgroundColor: palette.greenDark, borderColor: palette.greenDark },
  presetText: { color: palette.ink, fontSize: 12, fontWeight: "800" },
  presetTextActive: { color: palette.white },
  customRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, marginTop: 4 },
  daysInput: { width: 70, backgroundColor: palette.background, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card, paddingVertical: 8, fontSize: 13, color: palette.ink },
  createHint: { color: palette.muted, fontSize: 11, textAlign: "right", marginTop: 10 },
  createBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: palette.greenDark, borderRadius: radius.card, paddingVertical: 12, marginTop: 10 },
  createBtnText: { color: palette.white, fontSize: 13, fontWeight: "900" },
});
