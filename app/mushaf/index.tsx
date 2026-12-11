import React, { useCallback, useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { AppHeader, AppScreen } from "../../components/ui";
import { palette, radius } from "../../lib/theme";
import {
  getChapters,
  getJuzStartPages,
  pageOfSurah,
  toArabicDigits,
  TOTAL_AYAHS,
  TOTAL_PAGES,
} from "../../lib/quran-data";
import {
  loadMushafState,
  planDayIndex,
  planPortion,
  planProgress,
  saveMushafState,
  type MushafState,
} from "../../lib/mushaf-store";

type TabKey = "surahs" | "juz" | "marks" | "khatma";

const TABS: { key: TabKey; label: string }[] = [
  { key: "surahs", label: "السور" },
  { key: "juz", label: "الأجزاء" },
  { key: "marks", label: "علاماتي" },
  { key: "khatma", label: "الختمة" },
];

export default function MushafHomeScreen() {
  const router = useRouter();
  const [state, setState] = useState<MushafState | null>(null);
  const [tab, setTab] = useState<TabKey>("surahs");
  const [surahFilter, setSurahFilter] = useState("");

  useFocusEffect(useCallback(() => {
    let mounted = true;
    void loadMushafState().then((s) => {
      if (mounted) setState(s);
    });
    return () => {
      mounted = false;
    };
  }, []));

  const chapters = useMemo(() => getChapters(), []);
  const juzStarts = useMemo(() => getJuzStartPages(), []);
  const activePlan = state?.plans.find((p) => p.id === state.activePlanId) ?? null;

  const filteredChapters = useMemo(() => {
    const q = surahFilter.trim();
    if (!q) return chapters;
    return chapters.filter((c) => c.name.includes(q) || String(c.id) === q);
  }, [chapters, surahFilter]);

  const openPage = (page: number, highlight?: string) => {
    router.push({ pathname: "/mushaf/page", params: { page: String(page), highlight: highlight ?? "" } });
  };

  return (
    <AppScreen>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backBtn} accessibilityLabel="رجوع">
            <MaterialCommunityIcons name="arrow-right" size={20} color={palette.greenDark} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <AppHeader eyebrow="كتاب الله" title="المصحف الشريف" subtitle="مصحف المدينة، رواية حفص عن عاصم، مع التلاوة والتفسير والختمة." />
          </View>
        </View>

        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL("https://tanzil.net/")}><Text style={[styles.emptyText, { textDecorationLine: "underline" }]}>النص وترقيم الصفحات: مشروع تنزيل (Tanzil)</Text></Pressable>
        <View style={styles.statsCard}>
          <View style={styles.statBox}><Text style={styles.statValue}>{toArabicDigits(114)}</Text><Text style={styles.statLabel}>سورة</Text></View>
          <View style={styles.statBox}><Text style={styles.statValue}>{toArabicDigits(TOTAL_PAGES)}</Text><Text style={styles.statLabel}>صفحة</Text></View>
          <View style={styles.statBox}><Text style={styles.statValue}>{toArabicDigits(TOTAL_AYAHS)}</Text><Text style={styles.statLabel}>آية</Text></View>
          <View style={styles.statBox}><Text style={styles.statValue}>{toArabicDigits(30)}</Text><Text style={styles.statLabel}>جزء</Text></View>
        </View>

        <View style={styles.actionsRow}>
          {state?.lastPage ? (
            <Pressable onPress={() => openPage(state.lastPage!)} style={({ pressed }) => [styles.resumeCard, pressed && { opacity: 0.85 }]}>
              <MaterialCommunityIcons name="book-play-outline" size={22} color={palette.gold} />
              <View style={{ flex: 1, alignItems: "flex-end" }}>
                <Text style={styles.resumeTitle}>أكمل القراءة</Text>
                <Text style={styles.resumeSub}>من صفحة {toArabicDigits(state.lastPage)}</Text>
              </View>
            </Pressable>
          ) : (
            <Pressable onPress={() => openPage(1)} style={({ pressed }) => [styles.resumeCard, pressed && { opacity: 0.85 }]}>
              <MaterialCommunityIcons name="book-open-variant" size={22} color={palette.gold} />
              <View style={{ flex: 1, alignItems: "flex-end" }}>
                <Text style={styles.resumeTitle}>ابدأ القراءة</Text>
                <Text style={styles.resumeSub}>من فاتحة الكتاب</Text>
              </View>
            </Pressable>
          )}
          <Pressable onPress={() => router.push("/mushaf/search")} style={({ pressed }) => [styles.searchCard, pressed && { opacity: 0.85 }]}>
            <MaterialCommunityIcons name="magnify" size={22} color={palette.greenDark} />
            <Text style={styles.searchText}>بحث في الآيات</Text>
          </Pressable>
        </View>

        {activePlan ? (
          <Pressable onPress={() => router.push("/mushaf/khatma")} style={({ pressed }) => [styles.planCard, pressed && { opacity: 0.85 }]}>
            <View style={{ flex: 1, alignItems: "flex-end" }}>
              <Text style={styles.planName}>{activePlan.name}</Text>
              <Text style={styles.planSub}>
                ورد اليوم: صفحة {toArabicDigits(planPortion(activePlan, planDayIndex(activePlan)).from)} - {toArabicDigits(planPortion(activePlan, planDayIndex(activePlan)).to)} · أتممت {toArabicDigits(planProgress(activePlan).pct)}٪
              </Text>
            </View>
            <MaterialCommunityIcons name="flag-checkered" size={22} color={palette.green} />
          </Pressable>
        ) : null}

        <View style={styles.tabsRow}>
          {TABS.map((t) => (
            <Pressable key={t.key} onPress={() => setTab(t.key)} style={[styles.tabPill, tab === t.key && styles.tabPillActive]}>
              <Text style={[styles.tabText, tab === t.key && styles.tabTextActive]}>{t.label}</Text>
            </Pressable>
          ))}
        </View>

        {tab === "surahs" ? (
          <>
            <TextInput
              value={surahFilter}
              onChangeText={setSurahFilter}
              placeholder="ابحث باسم السورة أو رقمها…"
              placeholderTextColor={palette.muted}
              style={styles.filterInput}
              textAlign="right"
            />
            {filteredChapters.map((c) => (
              <Pressable key={c.id} onPress={() => openPage(pageOfSurah(c.id))} style={({ pressed }) => [styles.row, pressed && { opacity: 0.75 }]}>
                <View style={styles.rowNum}><Text style={styles.rowNumText}>{toArabicDigits(c.id)}</Text></View>
                <View style={{ flex: 1, alignItems: "flex-end" }}>
                  <Text style={styles.rowTitle}>سورة {c.name}</Text>
                  <Text style={styles.rowSub}>{c.place} · {toArabicDigits(c.verses)} آية · صفحة {toArabicDigits(pageOfSurah(c.id))}</Text>
                </View>
                <MaterialCommunityIcons name="chevron-left" size={18} color={palette.muted} />
              </Pressable>
            ))}
          </>
        ) : null}

        {tab === "juz" ? (
          <>
            {juzStarts.map((page, i) => (
              <Pressable key={i} onPress={() => openPage(page)} style={({ pressed }) => [styles.row, pressed && { opacity: 0.75 }]}>
                <View style={styles.rowNum}><Text style={styles.rowNumText}>{toArabicDigits(i + 1)}</Text></View>
                <View style={{ flex: 1, alignItems: "flex-end" }}>
                  <Text style={styles.rowTitle}>الجزء {toArabicDigits(i + 1)}</Text>
                  <Text style={styles.rowSub}>يبدأ من صفحة {toArabicDigits(page)}</Text>
                </View>
                <MaterialCommunityIcons name="chevron-left" size={18} color={palette.muted} />
              </Pressable>
            ))}
          </>
        ) : null}

        {tab === "marks" ? (
          <>
            {(state?.bookmarks.length ?? 0) === 0 && (state?.notes.length ?? 0) === 0 ? (
              <Text style={styles.emptyText}>لا توجد علامات أو ملاحظات بعد. افتح المصحف واضغط على أي آية لإضافتها هنا.</Text>
            ) : null}
            {(state?.bookmarks ?? []).map((b) => (
              <Pressable key={`b-${b.key}`} onPress={() => openPage(b.page, b.key)} style={({ pressed }) => [styles.row, pressed && { opacity: 0.75 }]}>
                <MaterialCommunityIcons name="bookmark" size={19} color={palette.gold} />
                <View style={{ flex: 1, alignItems: "flex-end" }}>
                  <Text style={styles.rowTitle}>{b.label}</Text>
                  <Text style={styles.rowSub}>صفحة {toArabicDigits(b.page)}</Text>
                </View>
                <Pressable
                  hitSlop={8}
                  onPress={() => {
                    const next = state ? { ...state, bookmarks: state.bookmarks.filter((x) => x.key !== b.key) } : state;
                    if (next) {
                      setState(next);
                      void saveMushafState(next);
                    }
                  }}
                  accessibilityLabel="حذف العلامة"
                >
                  <MaterialCommunityIcons name="trash-can-outline" size={18} color={palette.muted} />
                </Pressable>
              </Pressable>
            ))}
            {(state?.notes ?? []).map((n) => (
              <Pressable key={`n-${n.key}`} onPress={() => openPage(n.page, n.key)} style={({ pressed }) => [styles.row, pressed && { opacity: 0.75 }]}>
                <MaterialCommunityIcons name="note-text" size={19} color={palette.green} />
                <View style={{ flex: 1, alignItems: "flex-end" }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{n.text}</Text>
                  <Text style={styles.rowSub}>آية {n.key} · صفحة {toArabicDigits(n.page)}</Text>
                </View>
              </Pressable>
            ))}
          </>
        ) : null}

        {tab === "khatma" ? (
          <View>
            <Text style={styles.emptyText}>
              خطط الختمة تساعدك توزع صفحات المصحف على عدد الأيام التي تناسبك وتتابع تقدمك يومًا بيوم.
            </Text>
            <Pressable onPress={() => router.push("/mushaf/khatma")} style={({ pressed }) => [styles.planButton, pressed && { opacity: 0.85 }]}>
              <MaterialCommunityIcons name="flag-plus-outline" size={19} color={palette.white} />
              <Text style={styles.planButtonText}>{activePlan ? "إدارة خطط الختمة" : "أنشئ خطة ختمة"}</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 30 },
  headerRow: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 8, paddingLeft: 8 },
  backBtn: { marginTop: 4, width: 34, height: 34, borderRadius: 17, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, alignItems: "center", justifyContent: "center" },
  statsCard: { flexDirection: "row-reverse", gap: 8, marginHorizontal: 18, marginTop: 4 },
  statBox: { flex: 1, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card, paddingVertical: 10, alignItems: "center" },
  statValue: { color: palette.green, fontSize: 16, fontWeight: "900" },
  statLabel: { color: palette.muted, fontSize: 10, marginTop: 2 },
  actionsRow: { flexDirection: "row-reverse", gap: 9, marginHorizontal: 18, marginTop: 12 },
  resumeCard: { flex: 1.4, flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: palette.greenDark, borderRadius: radius.card, padding: 14 },
  resumeTitle: { color: palette.white, fontSize: 14, fontWeight: "900" },
  resumeSub: { color: "#D6E1D9", fontSize: 11, marginTop: 3 },
  searchCard: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card, padding: 12 },
  searchText: { color: palette.ink, fontSize: 12, fontWeight: "800" },
  planCard: { flexDirection: "row-reverse", alignItems: "center", gap: 10, marginHorizontal: 18, marginTop: 10, backgroundColor: "#F4ECD4", borderWidth: 1, borderColor: palette.gold, borderRadius: radius.card, padding: 12 },
  planName: { color: palette.greenDark, fontSize: 13.5, fontWeight: "900" },
  planSub: { color: palette.ink, fontSize: 11, marginTop: 3 },
  tabsRow: { flexDirection: "row-reverse", gap: 8, marginHorizontal: 18, marginTop: 14, marginBottom: 10 },
  tabPill: { flex: 1, alignItems: "center", paddingVertical: 9, borderRadius: radius.pill, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border },
  tabPillActive: { backgroundColor: palette.greenDark, borderColor: palette.greenDark },
  tabText: { color: palette.ink, fontSize: 12, fontWeight: "800" },
  tabTextActive: { color: palette.white },
  filterInput: { marginHorizontal: 18, marginBottom: 8, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card, paddingHorizontal: 14, paddingVertical: 10, fontSize: 13, color: palette.ink },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 10, marginHorizontal: 18, marginBottom: 8, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card, padding: 12 },
  rowNum: { width: 34, height: 34, borderRadius: 17, backgroundColor: palette.greenDark, alignItems: "center", justifyContent: "center" },
  rowNumText: { color: palette.gold, fontSize: 13, fontWeight: "900" },
  rowTitle: { color: palette.ink, fontSize: 14, fontWeight: "900" },
  rowSub: { color: palette.muted, fontSize: 11, marginTop: 3 },
  emptyText: { color: palette.muted, fontSize: 12.5, lineHeight: 21, textAlign: "right", marginHorizontal: 20, marginTop: 8 },
  planButton: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, marginHorizontal: 18, marginTop: 12, backgroundColor: palette.greenDark, borderRadius: radius.card, paddingVertical: 13 },
  planButtonText: { color: palette.white, fontSize: 13.5, fontWeight: "900" },
});
