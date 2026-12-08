import io
p = 'android/app/build.gradle'
s = io.open(p, encoding='utf-8').read()
def rep(old, new):
    global s
    assert s.count(old) == 1, old
    s = s.replace(old, new)
rep('versionCode 1\n', 'versionCode 2\n')
rep("            keyPassword 'android'\n        }\n    }\n",
    "            keyPassword 'android'\n        }\n        release {\n"
    "            def f = rootProject.file(\"keystore.properties\")\n"
    "            def kp = new Properties()\n            kp.load(new FileInputStream(f))\n"
    "            storeFile file(kp['storeFile'])\n            storePassword kp['storePassword']\n"
    "            keyAlias kp['keyAlias']\n            keyPassword kp['keyPassword']\n        }\n    }\n")
rep("            // Caution! In production, you need to generate your own keystore file.\n"
    "            // see https://reactnative.dev/docs/signed-apk-android.\n"
    "            signingConfig signingConfigs.debug\n",
    "            signingConfig signingConfigs.release\n")
io.open(p, 'w', encoding='utf-8').write(s)
print('signing wired')
