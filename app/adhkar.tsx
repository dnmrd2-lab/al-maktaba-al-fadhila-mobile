import React, { useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { AppHeader, AppScreen, Pill } from "../components/ui";
import { palette } from "../lib/theme";

const shared = [
  { id: "bismillah", title: "بسم الله الذي لا يضر", text: "بِسْمِ اللَّهِ الَّذِي لَا يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلَا فِي السَّمَاءِ وَهُوَ السَّمِيعُ الْعَلِيمُ", count: 3, source: "الترمذي ٣٣٨٨", url: "https://sunnah.com/tirmidhi:3388" },
  { id: "afiya", title: "سؤال العافية", text: "اللَّهُمَّ إِنِّي أَسْأَلُكَ الْعَافِيَةَ فِي الدُّنْيَا وَالْآخِرَةِ، اللَّهُمَّ إِنِّي أَسْأَلُكَ الْعَفْوَ وَالْعَافِيَةَ فِي دِينِي وَدُنْيَايَ وَأَهْلِي وَمَالِي، اللَّهُمَّ اسْتُرْ عَوْرَاتِي وَآمِنْ رَوْعَاتِي، اللَّهُمَّ احْفَظْنِي مِنْ بَيْنِ يَدَيَّ وَمِنْ خَلْفِي وَعَنْ يَمِينِي وَعَنْ شِمَالِي وَمِنْ فَوْقِي، وَأَعُوذُ بِعَظَمَتِكَ أَنْ أُغْتَالَ مِنْ تَحْتِي", count: 1, source: "أبو داود ٥٠٧٤", url: "https://sunnah.com/abudawud:5074" },
];

export default function AdhkarScreen() {
  const router = useRouter();
  const [evening, setEvening] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const entries = [{ id: "time", title: evening ? "اللهم بك أمسينا" : "اللهم بك أصبحنا", count: 1, source: "أبو داود ٥٠٦٨", url: "https://sunnah.com/abudawud:5068", text: evening
    ? "اللَّهُمَّ بِكَ أَمْسَيْنَا وَبِكَ نَحْيَا وَبِكَ نَمُوتُ وَإِلَيْكَ النُّشُورُ"
    : "اللَّهُمَّ بِكَ أَصْبَحْنَا وَبِكَ أَمْسَيْنَا وَبِكَ نَحْيَا وَبِكَ نَمُوتُ وَإِلَيْكَ النُّشُورُ" }, ...shared];
  return <AppScreen><ScrollView contentContainerStyle={styles.content}>
    <Pressable onPress={() => router.canGoBack() ? router.back() : router.replace("/")} style={styles.back}><Text style={styles.action}>رجوع</Text></Pressable>
    <AppHeader eyebrow="ذكر ودعاء" title="أذكار الصباح والمساء" subtitle="مختارات مع مصدر كل ذكر وعدّاد للتكرار." />
    <View style={styles.row}><Pill label="الصباح" selected={!evening} onPress={() => setEvening(false)} /><Pill label="المساء" selected={evening} onPress={() => setEvening(true)} /></View>
    {entries.map((item) => {
      const key = `${evening}:${item.id}`, n = counts[key] ?? 0;
      return <View key={key} style={styles.card}>
        <Text style={styles.title}>{item.title}</Text><Text style={styles.text}>{item.text}</Text>
        <View style={styles.row}>
          <Pill label={n >= item.count ? "تمّ" : `تم ${n} من ${item.count}`} selected={n >= item.count} onPress={() => setCounts((p) => ({ ...p, [key]: Math.min(item.count, (p[key] ?? 0) + 1) }))} />
          {n ? <Pill label="إعادة العدّ" onPress={() => setCounts((p) => ({ ...p, [key]: 0 }))} /> : null}
          <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(item.url)}><Text style={styles.action}>{item.source}</Text></Pressable>
        </View>
      </View>;
    })}
  </ScrollView></AppScreen>;
}
const styles = StyleSheet.create({
  content: { paddingBottom: 28 }, back: { alignSelf: "flex-end", padding: 12 },
  row: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 8, alignItems: "center", padding: 6 },
  card: { margin: 10, borderRadius: 14, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, padding: 12 },
  title: { fontWeight: "800", color: palette.greenDark, textAlign: "right", fontSize: 16 },
  text: { fontSize: 20, lineHeight: 38, color: palette.ink, textAlign: "right", writingDirection: "rtl", marginVertical: 10 },
  action: { color: palette.green, textDecorationLine: "underline", padding: 6 },
});
