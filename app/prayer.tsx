import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Linking, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppHeader, AppScreen, FeedbackPanel } from "../components/ui";
import { palette, radius } from "../lib/theme";

import { ADHAN_PRAYERS, DEFAULT_PLACE, datesInZone, parseAdhanPreference, placeQuery, validateTimings, type AdhanPrayer, type Place, type PrayerKey, type Timings } from "../lib/prayer-times";

const ADHAN_PREF_KEY = "al_fadhila_adhan_notifications_v1";
const LOCATION_KEY = "al_fadhila_prayer_place_v1";
const ADHAN_CHANNEL = "prayer-adhan-v1";
const ADHAN_ID = "fadhila-adhan:";
const FALLBACK_ZONE = "Asia/Riyadh";
const PRAYER_LABELS: { key: PrayerKey; label: string; icon: string }[] = [
  { key: "Fajr", label: "الفجر", icon: "weather-sunset-up" },
  { key: "Sunrise", label: "الشروق", icon: "white-balance-sunny" },
  { key: "Dhuhr", label: "الظهر", icon: "weather-sunny" },
  { key: "Asr", label: "العصر", icon: "weather-partly-cloudy" },
  { key: "Maghrib", label: "المغرب", icon: "weather-sunset-down" },
  { key: "Isha", label: "العشاء", icon: "weather-night" },
];

type HijriDate = { day: string; monthAr: string; year: string; weekdayAr: string };

type CalendarDay = {
  gregDay: number;
  hijriDay: string;
  isToday: boolean;
};

function toArabicDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${toArabicDigits(h)}:${toArabicDigits(String(m).padStart(2, "0"))}:${toArabicDigits(String(s).padStart(2, "0"))}`;
}

let pendingSchedule = Promise.resolve();
function scheduleAdhan(days: Timings[], enabled: AdhanPrayer[]) {
  if (Platform.OS !== "android") return Promise.resolve();
  const update = async () => {
    const prior = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(prior.filter((n) => n.identifier.startsWith(ADHAN_ID) ||
      (n.content.body === "تقبل الله طاعتكم." && n.content.title?.startsWith("حان الآن وقت صلاة ")))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
    if (!enabled.length || !days.length) return;
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return;
    await Notifications.setNotificationChannelAsync(ADHAN_CHANNEL, { name: "تنبيهات الأذان", importance: Notifications.AndroidImportance.HIGH, sound: "adhan.wav" });
    for (const times of days) for (const key of enabled) {
      const label = PRAYER_LABELS.find((p) => p.key === key)?.label;
      const time = new Date(times[key]);
      if (time.getTime() <= Date.now()) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: `${ADHAN_ID}${key}:${time.toISOString()}`,
        content: { title: `حان الآن وقت صلاة ${label}`, sound: "adhan.wav", data: { kind: "adhan" } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: time, channelId: ADHAN_CHANNEL },
      });
    }
  };
  const run = pendingSchedule.then(update);
  pendingSchedule = run.catch(() => {});
  return run;
}

if (Platform.OS === "android") Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const isAdhan = notification.request.content.data?.kind === "adhan";
    return { shouldShowBanner: isAdhan, shouldShowList: isAdhan, shouldPlaySound: isAdhan, shouldSetBadge: false };
  },
});

async function fetchDay(place: Place, stamp: string, signal: AbortSignal) {
  const params = placeQuery(place);
  params.set("iso8601", "true");
  const res = await fetch(`https://api.aladhan.com/v1/${"city" in place ? "timingsByCity" : "timings"}/${stamp}?${params}`, { signal });
  const json = await res.json();
  if (!res.ok || json?.code !== 200 || typeof json.data?.meta?.timezone !== "string") throw new Error("timings");
  return { timings: validateTimings(json.data.timings), zone: json.data.meta.timezone as string, date: json.data.date };
}

export default function PrayerScreen() {
  const router = useRouter();
  const [place, setPlace] = useState<Place | null>(null);
  const [manual, setManual] = useState(false);
  const [country, setCountry] = useState("");
  const [city, setCity] = useState("");
  const [zone, setZone] = useState(FALLBACK_ZONE);
  const [day, setDay] = useState<Awaited<ReturnType<typeof fetchDay>> | null>(null);
  const [tomorrow, setTomorrow] = useState<Timings | null>(null);
  const [readyPlace, setReadyPlace] = useState<Place | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const [enabled, setEnabled] = useState<AdhanPrayer[] | null>(null);
  const [refreshCount, refresh] = useState(0);
  const timings = readyPlace === place ? day?.timings : undefined;
  const dateStamp = datesInZone(new Date(nowTick), zone).stamp;
  const locationLabel = !place ? "" : "city" in place ? `${place.city}، ${place.country}` : place.label;
  const h = day?.date?.hijri;
  const g = day?.date?.gregorian;
  const hijri: HijriDate | null = h ? { day: String(h.day), monthAr: h.month?.ar ?? "", year: String(h.year), weekdayAr: h.weekday?.ar ?? "" } : null;
  const gregorianLine = g ? `${g.weekday?.en ?? ""} ${g.day ?? ""} ${g.month?.en ?? ""} ${g.year ?? ""} م` : "";
  const [calendarDays, setCalendarDays] = useState<CalendarDay[]>([]);
  const [calendarOffset, setCalendarOffset] = useState(0); // months from today
  const [firstWeekday, setFirstWeekday] = useState(0);
  const locationRequest = useRef(0);
  const useDevice = useCallback(async () => {
    const request = ++locationRequest.current;
    setManual(false);
    setPlace(DEFAULT_PLACE);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) return;
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (request !== locationRequest.current) return;
      setPlace({ latitude: coords.latitude, longitude: coords.longitude, label: "موقع الجهاز" });
    } catch { /* labelled Buraydah fallback */ }
  }, []);

  useEffect(() => {
    const start = ++locationRequest.current;
    void AsyncStorage.getItem(LOCATION_KEY).then((raw) => {
      if (start !== locationRequest.current) return;
      let saved: { country?: string; city?: string } = {};
      try { saved = JSON.parse(raw ?? '{}') ?? {}; } catch { /* use location */ }
      if (saved.country && saved.city) {
        setPlace({ country: saved.country, city: saved.city });
        setCity(saved.city); setCountry(saved.country); setManual(true);
      } else void useDevice();
    }).catch(() => { if (start === locationRequest.current) void useDevice(); });
    void AsyncStorage.getItem(ADHAN_PREF_KEY).then((raw) => setEnabled(parseAdhanPreference(raw))).catch(() => setEnabled([]));
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    const sub = AppState.addEventListener("change", (state) => { if (state === "active") refresh((x) => x + 1); });
    return () => { ++locationRequest.current; clearInterval(timer); sub.remove(); };
  }, [useDevice]);

  useEffect(() => {
    if (!place) return;
    const ctrl = new AbortController();
    setLoadError(null);
    void (async () => {
      let fetchedToday = false;
      try {
        const first = await fetchDay(place, dateStamp, ctrl.signal);
        const now = new Date();
        const local = datesInZone(now, first.zone);
        const today = local.stamp === dateStamp ? first : await fetchDay(place, local.stamp, ctrl.signal);
        if (ctrl.signal.aborted) return;
        fetchedToday = true;
        setZone(today.zone); setDay(today); setTomorrow(null); setReadyPlace(place);
        const next = await fetchDay(place, datesInZone(now, today.zone, 1).stamp, ctrl.signal);
        if (!ctrl.signal.aborted) setTomorrow(next.timings);
      } catch {
        if (!ctrl.signal.aborted && !fetchedToday) setLoadError("تعذر جلب المواقيت. راجع اسم المدينة والبلد واتصال الإنترنت.");
      }
    })();
    return () => ctrl.abort();
    // dateStamp changes only at midnight for the selected location.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place, dateStamp, refreshCount]);

  useEffect(() => {
    if (!enabled || (!timings && !readyPlace && enabled.length)) return;
    void scheduleAdhan(timings ? tomorrow ? [timings, tomorrow] : [timings] : [], enabled)
      .catch(() => setScheduleError("تعذرت جدولة التنبيهات. راجع إعدادات الإشعارات في  الجهاز."));
  }, [timings, tomorrow, enabled, readyPlace]);

  useEffect(() => {
    if (!place) return;
    const ctrl = new AbortController();
    const date = datesInZone(new Date(), zone).date;
    date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() + calendarOffset);
    const path = "city" in place ? "calendarByCity" : "calendar";
    const url = `https://api.aladhan.com/v1/${path}/${date.getUTCFullYear()}/${date.getUTCMonth() + 1}?${placeQuery(place)}`;
    void fetch(url, { signal: ctrl.signal }).then((r) => r.json()).then((json) => {
      if (ctrl.signal.aborted) return;
      const rows = Array.isArray(json?.data) ? json.data : [];
      const currentDay = datesInZone(new Date(), zone).day;
      setFirstWeekday((date.getUTCDay() + 1) % 7);
      setCalendarDays(rows.map((row: any) => ({ gregDay: Number(row?.date?.gregorian?.day), hijriDay: String(row?.date?.hijri?.day ?? ""), isToday: calendarOffset === 0 && Number(row?.date?.gregorian?.day) === currentDay })));
    }).catch(() => { if (!ctrl.signal.aborted) setCalendarDays([]); });
    return () => ctrl.abort();
  }, [place, zone, calendarOffset, dateStamp]);

  const nextPrayer = useMemo(() => {
    if (!timings) return null;
    for (const { key, label } of PRAYER_LABELS) {
      if (key !== "Sunrise" && Date.parse(timings[key]) > nowTick) return { label, when: new Date(timings[key]) };
    }
    return tomorrow ? { label: "الفجر", when: new Date(tomorrow.Fajr) } : null;
  }, [timings, tomorrow, nowTick]);

  const toggleAdhan = async (key: AdhanPrayer, value: boolean) => {
    setScheduleError(null);
    try {
      if (value) {
        await Notifications.setNotificationChannelAsync(ADHAN_CHANNEL, { name: "تنبيهات الأذان", importance: Notifications.AndroidImportance.HIGH, sound: "adhan.wav" });
        if (!(await Notifications.requestPermissionsAsync()).granted) {
          setScheduleError("اسمح بالإشعارات في إعدادات الجهاز لتشغيل الأذان.");
          return;
        }
      }
      setEnabled((prev) => {
        const next = value ? ADHAN_PRAYERS.filter((p) => p === key || prev?.includes(p)) : (prev ?? []).filter((p) => p !== key);
        void AsyncStorage.setItem(ADHAN_PREF_KEY, JSON.stringify(next)).catch(() => setScheduleError("تعذر حفظ إعداد التنبيه."));
        return next;
      });
    } catch { setScheduleError("تعذر حفظ إعداد التنبيه."); }
  };

  const calendarTitle = useMemo(() => {
    const base = datesInZone(new Date(), zone).date;
    base.setUTCDate(1);
    base.setUTCMonth(base.getUTCMonth() + calendarOffset);
    const names = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
    return `${names[base.getUTCMonth()]} ${toArabicDigits(base.getUTCFullYear())}`;
  }, [calendarOffset, zone, dateStamp]);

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

        <View style={styles.adhanCard}>
          <Pressable onPress={() => setManual((x) => !x)} accessibilityRole="button"><Text style={styles.adhanTitle}>اختيار البلد والمدينة</Text></Pressable>
          <Pressable onPress={() => { void AsyncStorage.removeItem(LOCATION_KEY).catch(() => {}); void useDevice(); }} accessibilityRole="button"><Text style={styles.adhanTitle}>استخدم موقع الجهاز</Text></Pressable>
        </View>
        {manual ? <View style={styles.manualCard}>
          <TextInput style={styles.field} value={country} onChangeText={setCountry} placeholder="البلد" accessibilityLabel="البلد" maxLength={80} />
          <TextInput style={styles.field} value={city} onChangeText={setCity} placeholder="المدينة" accessibilityLabel="المدينة" maxLength={80} />
          <Pressable disabled={!country.trim() || !city.trim()} onPress={() => {
            ++locationRequest.current;
            const next = { country: country.trim(), city: city.trim() };
            void AsyncStorage.setItem(LOCATION_KEY, JSON.stringify(next)).catch(() => {});
            setPlace(next);
          }} accessibilityRole="button"><Text style={styles.adhanTitle}>عرض المواقيت</Text></Pressable>
        </View> : null}
        {Platform.OS === "android" ? <Text style={[styles.adhanNote, { marginHorizontal: 20 }]} onPress={() => void Linking.openURL("https://commons.wikimedia.org/wiki/File:Azan.ogg")}>تسجيل الأذان: Andrewler، ترخيص CC BY-SA 4.0، تحويل إلى WAV.</Text> : null}
        {scheduleError ? <FeedbackPanel title="تنبيهات الأذان" message={scheduleError} /> : null}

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
                    {Platform.OS === "android" && key !== "Sunrise" ? <Switch accessibilityLabel={`أذان ${label}`} value={enabled?.includes(key) ?? false} onValueChange={(v) => void toggleAdhan(key, v)} disabled={enabled === null} /> : null}
                    <Text style={[styles.timeValue, isNext && styles.timeLabelNext]}>{toArabicDigits(timings[key].slice(11,16))}</Text>
                  </View>
                );
              })}
            </View>

            <Text style={[styles.adhanNote, { marginHorizontal: 20 }]}>{Platform.OS === "android" ? "اضبط تنبيه كل صلاة على حدة. تُجدول مواقيت اليوم والغد عند فتح شاشة الصلاة. يعتمد سماع الأذان على إعدادات الجهاز." : "المواقيت والتقويم متاحان في المتصفح. تنبيهات الأذان في الخلفية ليست متاحة هنا."}</Text>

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
  manualCard: { marginHorizontal: 18, gap: 8, padding: 12, alignItems: "stretch" },
  field: { borderWidth: 1, borderColor: palette.border, borderRadius: 8, padding: 10, textAlign: "right", backgroundColor: palette.surface, color: palette.ink },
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
