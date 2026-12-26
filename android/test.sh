#!/bin/sh
# يعمل على محاكي أندرويد في GitHub: يثبّت التطبيق ويربطه ويضيف النافذة إلى الشاشة ويلتقط صوراً.
mkdir -p out; P=io.github.amaljefri.katib
tap() { adb shell uiautomator dump /sdcard/u.xml >/dev/null; adb pull -q /sdcard/u.xml out/u.xml >/dev/null; B=$(grep -aoE "text=\"$1\"[^>]*bounds=\"[^\"]*\"" out/u.xml | head -1 | grep -oE '\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]' | tr '][,' '   '); set -- $B; [ -n "$4" ] && adb shell input tap $((($1+$3)/2)) $((($2+$4)/2)); sleep 3; }
shot() { sleep 2; adb exec-out screencap -p > out/$1.png; }
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb logcat -c
adb shell am start -W -n $P/.PreviewActivity; shot 1-sizes
adb shell am start -W -n $P/.MainActivity; shot 2-unlinked
adb shell "am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d 'katib://link?t=$(printf 'a%.0s' $(seq 64))'"; sleep 4; shot 3-linked
tap "إضافة النافذة إلى الشاشة"; shot 4-pin
tap "Add to home screen"; tap "Add automatically"; tap "ADD AUTOMATICALLY"; adb shell input keyevent KEYCODE_HOME; sleep 4; shot 5-home
adb shell run-as $P cat shared_prefs/katib.xml > out/prefs.xml
adb shell dumpsys appwidget | grep -A4 -i katib > out/appwidget.txt
adb logcat -d | grep -E "AndroidRuntime|$P" > out/log.txt
! grep -q "FATAL EXCEPTION" out/log.txt
