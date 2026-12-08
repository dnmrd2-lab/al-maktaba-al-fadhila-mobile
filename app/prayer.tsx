import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { useRouter } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppHeader, AppScreen, FeedbackPanel } from "../components/ui";
import { palette, radius } from "../lib/theme";

const DEFAULT_LOCATION = { latitude: 26.326, longitude: 43.975, label: "بريدة (افتراضي)" };
const METHOD = 4; // Umm Al-Qura University, Makkah
const ADHAN_PREF_KEY = "al_fadhila_adhan_notifications_v1";

type PrayerKey = "Fajr" | "Sunrise" | "Dhuhr" | "Asr" | "Maghrib" | "Isha";
const PRAYER_LABELS: { key: PrayerKey; label: string; icon: string }[] = [
  { key: "Fajr", label: "الفجر", icon: "weather-sunset-up" },
  { key: "Sunrise", label: "الشروق", icon: "white-balance-sunny" },
  { key: "Dhuhr", label: "الظهر", icon: "weather-sunny" },
  { key: "Asr", label: "العصر", icon: "weather-partly-cloudy" },
  { key: "Maghrib", label: "المغرب", icon: "weather-sunset-down" },
  { key: "Isha", label: "العشاء", icon: "weather-night" },
];

type Timings = Record<PrayerKey, string>;

type HijriDate = { day: string; monthAr: string; year: string; weekdayAr: string };

type CalendarDay = {
  gregDay: number;
  hijriDay: string;
  isToday: boolean;
};

function toArabicDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
}

function parseTimeToDate(time: string, base: Date): Date {
  const [hh, mm] = time.split(":").map((v) => parseInt(v, 10));
  const d = new Date(base);
  d.setHours(hh || 0, mm || 0, 0, 0);
  return d;
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${toArabicDigits(h)}:${toArabicDigits(String(m).padStart(2, "0"))}:${toArabicDigits(String(s).padStart(2, "0"))}`;
}

async function scheduleTodayAdhanNotifications(timings: Timings) {
  if (Platform.OS === "web") return;
  try {
    const permission = await Notifications.requestPermissionsAsync();
    if (!permission.granted) return;
    await Notifications.cancelAllScheduledNotificationsAsync();
    const now = new Date();
    for (const { key, label } of PRAYER_LABELS) {
      if (key === "Sunrise") continue;
      const when = parseTimeToDate(timings[key], now);
      if (when.getTime() <= now.getTime()) continue;
      await Notifications.scheduleNotificationAsync({
        content: {
          title: `حان الآن وقت صلاة ${label}`,
          body: "تقبل الله طاعتكم.",
          sound: true,
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when },
      });
    }
  } catch {
    // Notifications are best-effort
  }
}

export default function PrayerScreen() {
  const router = useRouter();
  const [locationLabel, setLocationLabel] = useState<string>(DEFAULT_LOCATION.label);
  const [coords, setCoords] = useState<{ latitude: number; longitude: number }>({
    latitude: DEFAULT_LOCATION.latitude,
    longitude: DEFAULT_LOCATION.longitude,
  });
  const [timings, setTimings] = useState<Timings | null>(null);
  const [hijri, setHijri] = useState<HijriDate | null>(null);
  const [gregorianLine, setGregorianLine] = useState<string>("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const [adhanEnabled, setAdhanEnabled] = useState(false);
  const [calendarDays, setCalendarDays] = useState<CalendarDay[]>([]);
  const [calendarOffset, setCalendarOffset] = useState(0); // months from today
  const [firstWeekday, setFirstWeekday] = useState(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Countdown ticker
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Resolve device location
  useEffect(() => {
    void (async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) return;
        const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (!mountedRef.current) return;
        setCoords({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        try {
          const places = await Location.reverseGeocodeAsync(position.coords);
          const city = places?.[0]?.city || places?.[0]?.region || "";
          if (mountedRef.current && city) setLocationLabel(city);
          else if (mountedRef.current) setLocationLabel("موقعك الحالي");
        } catch {
          if (mountedRef.current) setLocationLabel("موقعك الحالي");
        }
      } catch {
        // keep default location
      }
    })();
  }, []);

  // Load today's timings
  useEffect(() => {
    void (async () => {
      setLoadError(null);
      try {
        const today = new Date();
        const stamp = `${String(today.getDate()).padStart(2, "0")}-${String(today.getMonth() + 1).padStart(2, "0")}-${today.getFullYear()}`;
        const url = `https://api.aladhan.com/v1/timings/${stamp}?latitude=${coords.latitude}&longitude=${coords.longitude}&method=${METHOD}`;
        const response = await fetch(url);
        const json = await response.json();
        if (!mountedRef.current) return;
        if (json?.code !== 200 || !json?.data?.timings) throw new Error("bad_response");
        const t = json.data.timings;
        const clean: Timings = {
          Fajr: String(t.Fajr).slice(0, 5),
          Sunrise: String(t.Sunrise).slice(0, 5),
          Dhuhr: String(t.Dhuhr).slice(0, 5),
          Asr: String(t.Asr).slice(0, 5),
          Maghrib: String(t.Maghrib).slice(0, 5),
          Isha: String(t.Isha).slice(0, 5),
        };
        setTimings(clean);
        const h = json.data.date?.hijri;
        if (h) {
          setHijri({ day: String(h.day), monthAr: h.month?.ar ?? "", year: String(h.year), weekdayAr: h.weekday?.ar ?? "" });
        }
        const g = json.data.date?.gregorian;
        if (g) {
          setGregorianLine(`${g.weekday?.en ?? ""} ${g.day ?? ""} ${g.month?.en ?? ""} ${g.year ?? ""} م`);
        }
        const pref = await AsyncStorage.getItem(ADHAN_PREF_KEY);
        if (pref === "on" && Platform.OS !== "web") {
          setAdhanEnabled(true);
          void scheduleTodayAdhanNotifications(clean);
        }
      } catch {
        if (mountedRef.current) setLoadError("تعذر جلب مواقيت الصلاة. تحقق من الاتصال بالإنترنت.");
      }
    })();
  }, [coords]);

  // Load the Hijri/Gregorian month calendar
  useEffect(() => {
    void (async () => {
      try {
        const base = new Date();
        base.setDate(1);
        base.setMonth(base.getMonth() + calendarOffset);
        const month = base.getMonth() + 1;
        const year = base.getFullYear();
        const url = `https://api.aladhan.com/v1/gToHCalendar/${String(month).padStart(2, "0")}/${year}?latitude=${coords.latitude}&longitude=${coords.longitude}&method=${METHOD}`;
        const response = await fetch(url);
        const json = await response.json();
        if (!mountedRef.current) return;
        const rows = Array.isArray(json?.data) ? json.data : [];
        const today = new Date();
        const days: CalendarDay[] = rows.map((row: any) => ({
          gregDay: parseInt(row?.gregorian?.day ?? "0", 10),
          hijriDay: String(row?.hijri?.day ?? ""),
          isToday:
            calendarOffset === 0 &&
            parseInt(row?.gregorian?.day ?? "0", 10) === today.getDate(),
        }));
        setCalendarDays(days);
        // JS getDay(): 0=Sunday .. 6=Saturday. Arabic week starts Saturday.
        setFirstWeekday((base.getDay() + 1) % 7);
      } catch {
        setCalendarDays([]);
      }
    })();
  }, [coords, calendarOffset]);

  const nextPrayer = useMemo(() => {
    if (!timings) return null;
    const now = new Date(nowTick);
    for (const { key, label } of PRAYER_LABELS) {
      const when = parseTimeToDate(timings[key], now);
      if (when.getTime() > now.getTime()) return { label, when };
    }
    // After Isha: next is tomorrow's Fajr
    const fajr = parseTimeToDate(timings.Fajr, now);
    fajr.setDate(fajr.getDate() + 1);
    return { label: "الفجر", when: fajr };
  }, [timings, nowTick]);

  const toggleAdhan = async (value: boolean) => {
    setAdhanEnabled(value);
    await AsyncStorage.setItem(ADHAN_PREF_KEY, value ? "on" : "off");
    if (value && timings) {
      await scheduleTodayAdhanNotifications(timings);
    } else if (!value && Platform.OS !== "web") {
      try {
        await Notifications.cancelAllScheduledNotificationsAsync();
      } catch {
        // ignore
      }
    }
  };

  const calendarTitle = useMemo(() => {
    const base = new Date();
    base.setDate(1);
    base.setMonth(base.getMonth() + calendarOffset);
    const names = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
    return `${names[base.getMonth()]} ${toArabicDigits(base.getFullYear())}`;
  }, [calendarOffset]);

  return (
    <AppScreen>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backBtn} accessibilityLabel="رجوع">
            <MaterialCommunityIcons name="arrow-right" size={20} color={palette.greenDark} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <AppHeader eyebrow="عبادة وتقويم" title="مواقيت الصلاة" subtitle="مواقيت دقيقة حسب موقعك، مع التقويم الهجري والميلادي." />
          </View>
        </View>

        <View style={styles.locationCard}>
          <MaterialCommunityIcons name="map-marker-outline" size={18} color={palette.gold} />
          <Text style={styles.locationText}>{locationLabel}</Text>
        </View>

        {loadError ? <FeedbackPanel title="تعذر التحميل" message={loadError} /> : null}

        {timings ? (
          <>
            <View style={styles.datesCard}>
              {hijri ? (
                <Text style={styles.hijriText}>
                  {hijri.weekdayAr}، {toArabicDigits(hijri.day)} {hijri.monthAr} {toArabicDigits(hijri.year)} هـ
                </Text>
              ) : null}
              {gregorianLine ? <Text style={styles.gregText}>{gregorianLine}</Text> : null}
              {nextPrayer ? (
                <View style={styles.nextPill}>
                  <MaterialCommunityIcons name="bell-ring-outline" size={16} color={palette.greenDark} />
                  <Text style={styles.nextText}>
                    المتبقي حتى صلاة {nextPrayer.label}: {formatCountdown(nextPrayer.when.getTime() - nowTick)}
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={styles.timesCard}>
              {PRAYER_LABELS.map(({ key, label, icon }) => {
                const isNext = nextPrayer?.label === label;
                return (
                  <View key={key} style={[styles.timeRow, isNext && styles.timeRowNext]}>
                    <View style={styles.timeLabelBox}>
                      <MaterialCommunityIcons name={icon as any} size={18} color={isNext ? palette.gold : palette.green} />
                      <Text style={[styles.timeLabel, isNext && styles.timeLabelNext]}>{label}</Text>
                    </View>
                    <Text style={[styles.timeValue, isNext && styles.timeLabelNext]}>{toArabicDigits(timings[key])}</Text>
                  </View>
                );
              })}
            </View>

            {Platform.OS !== "web" ? (
              <View style={styles.adhanCard}>
                <View style={{ flex: 1, alignItems: "flex-end" }}>
                  <Text style={styles.adhanTitle}>تنبيهات الأذان</Text>
                  <Text style={styles.adhanNote}>إشعار عند دخول وقت كل صلاة. تُجدد التنبيهات عند فتح التطبيق.</Text>
                </View>
                <Switch value={adhanEnabled} onValueChange={(v) => void toggleAdhan(v)} trackColor={{ true: palette.green, false: "#c9c9c9" }} thumbColor={palette.white} />
              </View>
            ) : null}

            <View style={styles.calendarCard}>
              <View style={styles.calendarHeader}>
                <Pressable onPress={() => setCalendarOffset((v) => v + 1)} hitSlop={8} accessibilityLabel="الشهر التالي">
                  <MaterialCommunityIcons name="chevron-left" size={22} color={palette.greenDark} />
                </Pressable>
                <Text style={styles.calendarTitle}>{calendarTitle}</Text>
                <Pressable onPress={() => setCalendarOffset((v) => v - 1)} hitSlop={8} accessibilityLabel="الشهر السابق">
                  <MaterialCommunityIcons name="chevron-right" size={22} color={palette.greenDark} />
                </Pressable>
              </View>
              <View style={styles.weekRow}>
                {["سبت", "أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة"].map((d) => (
                  <Text key={d} style={styles.weekCell}>{d}</Text>
                ))}
              </View>
              <View style={styles.daysGrid}>
                {Array.from({ length: firstWeekday }).map((_, i) => (
                  <View key={`pad-${i}`} style={styles.dayCell} />
                ))}
                {calendarDays.map((day) => (
                  <View key={day.gregDay} style={[styles.dayCell, day.isToday && styles.dayCellToday]}>
                    <Text style={[styles.dayGreg, day.isToday && styles.dayTodayText]}>{toArabicDigits(day.gregDay)}</Text>
                    <Text style={[styles.dayHijri, day.isToday && styles.dayTodayText]}>{toArabicDigits(day.hijriDay)}</Text>
                  </View>
                ))}
              </View>
              <Text style={styles.calendarNote}>الرقم الكبير: اليوم الميلادي · الرقم الصغير: اليوم الهجري</Text>
            </View>
          </>
        ) : !loadError ? (
          <FeedbackPanel title="جارٍ تحميل المواقيت" loading />
        ) : null}
      </ScrollView>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 30 },
  headerRow: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 8, paddingLeft: 8 },
  backBtn: {
    marginTop: 4,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    alignItems: "center",
    justifyContent: "center",
  },
  locationCard: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 18,
    marginTop: 4,
    padding: 12,
    backgroundColor: palette.greenDark,
    borderRadius: radius.card,
  },
  locationText: { color: palette.white, fontSize: 13, fontWeight: "800" },
  datesCard: { marginHorizontal: 18, marginTop: 10, padding: 14, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card, alignItems: "center" },
  hijriText: { color: palette.ink, fontSize: 15, fontWeight: "900", textAlign: "center" },
  gregText: { color: palette.muted, fontSize: 12, marginTop: 5, textAlign: "center" },
  nextPill: { flexDirection: "row-reverse", alignItems: "center", gap: 7, marginTop: 11, backgroundColor: "#E8D8AD", borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8 },
  nextText: { color: palette.greenDark, fontSize: 13, fontWeight: "900" },
  timesCard: { marginHorizontal: 18, marginTop: 10, padding: 8, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card },
  timeRow: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", paddingVertical: 11, paddingHorizontal: 12, borderRadius: 10 },
  timeRowNext: { backgroundColor: palette.greenDark },
  timeLabelBox: { flexDirection: "row-reverse", alignItems: "center", gap: 9 },
  timeLabel: { color: palette.ink, fontSize: 14, fontWeight: "800" },
  timeLabelNext: { color: palette.white },
  timeValue: { color: palette.green, fontSize: 15, fontWeight: "900" },
  adhanCard: { flexDirection: "row-reverse", alignItems: "center", gap: 12, marginHorizontal: 18, marginTop: 10, padding: 14, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card },
  adhanTitle: { color: palette.ink, fontSize: 14, fontWeight: "900", textAlign: "right" },
  adhanNote: { color: palette.muted, fontSize: 11, marginTop: 4, textAlign: "right", lineHeight: 18 },
  calendarCard: { marginHorizontal: 18, marginTop: 10, padding: 12, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.border, borderRadius: radius.card },
  calendarHeader: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  calendarTitle: { color: palette.ink, fontSize: 14, fontWeight: "900" },
  weekRow: { flexDirection: "row-reverse" },
  weekCell: { flex: 1, textAlign: "center", color: palette.muted, fontSize: 10, fontWeight: "800", paddingVertical: 4 },
  daysGrid: { flexDirection: "row-reverse", flexWrap: "wrap" },
  dayCell: { width: "14.2857%", alignItems: "center", paddingVertical: 6, borderRadius: 8 },
  dayCellToday: { backgroundColor: palette.greenDark },
  dayGreg: { color: palette.ink, fontSize: 13, fontWeight: "900" },
  dayHijri: { color: palette.muted, fontSize: 9, marginTop: 1 },
  dayTodayText: { color: palette.white },
  calendarNote: { color: palette.muted, fontSize: 10, textAlign: "center", marginTop: 8 },
});
