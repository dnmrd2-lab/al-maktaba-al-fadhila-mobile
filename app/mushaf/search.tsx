import React, { useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { AppHeader, AppScreen } from "../../components/ui";
import { palette, radius } from "../../lib/theme";
import { getChapter, searchMushaf, toArabicDigits, type MushafSearchHit } from "../../lib/quran-data";

export default function MushafSearchScreen() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const results: MushafSearchHit[] = useMemo(() => searchMushaf(query), [query]);

  return (
    <AppScreen>
      <View style={styles.headerRow}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backBtn} accessibilityLabel="رجوع">
          <MaterialCommunityIcons name="arrow-right" size={20} color={palette.greenDark} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <AppHeader eyebrow="المصحف" title="بحث في الآيات" subtitle="ابحث بالرسم الإملائي العادي، دون الحاجة إلى التشكيل." />
        </View>
      </View>
      <View style={styles.inputWrap}>
        <MaterialCommunityIcons name="magnify" size={19} color={palette.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="مثال: وما قدروا الله حق قدره"
          placeholderTextColor={palette.muted}
          style={styles.input}
          textAlign="right"
          autoFocus
        />
      </View>
      {query.trim() ? (
        <Text style={styles.count}>{toArabicDigits(results.length)} نتيجة{results.length >= 60 ? " (أول ٦٠)" : ""}</Text>
      ) : null}
      <FlatList
        data={results}
        keyExtractor={(hit) => hit.key}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push({ pathname: "/mushaf/page", params: { page: String(item.page), highlight: item.key } })}
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.75 }]}
          >
            <View style={{ flex: 1, alignItems: "flex-end" }}>
              <Text style={styles.rowTitle}>{getChapter(item.surah).name} · الآية {toArabicDigits(item.ayah)}</Text>
              <Text style={styles.rowSnippet} numberOfLines={2}>{item.snippet}</Text>
              <Text style={styles.rowSub}>صفحة {toArabicDigits(item.page)} · الجزء {toArabicDigits(item.juz)}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-left" size={18} color={palette.muted} />
          </Pressable>
        )}
        ListEmptyComponent={
          query.trim() ? <Text style={styles.empty}>لا توجد نتائج مطابقة. جرّب صياغة أبسط بدون تشكيل.</Text> : null
        }
        contentContainerStyle={{ paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
      />
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 8, paddingLeft: 8 },
  backBtn: { marginTop: 4, width: 34, height: 34, borderRadius: 17, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, alignItems: "center", justifyContent: "center" },
  inputWrap: { flexDirection: "row-reverse", alignItems: "center", gap: 8, marginHorizontal: 18, marginTop: 4, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card, paddingHorizontal: 14 },
  input: { flex: 1, paddingVertical: 12, fontSize: 14, color: palette.ink },
  count: { color: palette.muted, fontSize: 11.5, textAlign: "right", marginHorizontal: 20, marginTop: 8 },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 10, marginHorizontal: 18, marginTop: 8, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card, padding: 12 },
  rowTitle: { color: palette.greenDark, fontSize: 13.5, fontWeight: "900" },
  rowSnippet: { color: palette.ink, fontSize: 14, lineHeight: 24, textAlign: "right", marginTop: 4, writingDirection: "rtl" },
  rowSub: { color: palette.muted, fontSize: 11, marginTop: 4 },
  empty: { color: palette.muted, fontSize: 12.5, textAlign: "center", marginTop: 30, lineHeight: 22 },
});
