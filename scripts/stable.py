"""Give the unsigned Clone a persistent identity and a monotonic Android version."""
from pathlib import Path
import sys
from clone import edit

PACKAGE = "com.ai.assistance.operit.livecompact"
CERT = "f329549b02f01004b457ebb995f39e26456c6aa21bf726b8257254b0af936750"


def configure(run):
    code = 100000 + int(run)
    if not 100000 < code <= 2100000000:
        raise ValueError("invalid build number")
    # OperitVersion.parse only accepts major.minor.patch[+numericBuild].
    edit(Path("app/build.gradle.kts"), [
        ("versionCode = 51", f"versionCode = {code}"),
        ('versionName = "1.12.2"', f'versionName = "1.12.2+{code}"'),
        ('''            applicationIdSuffix = ".clone"
            if (releaseSigningConfig != null) {
                signingConfig = releaseSigningConfig
            }''', '''            applicationIdSuffix = ".livecompact"
            isDebuggable = false
            signingConfig = null'''),
        ('"app_name", "Operit Clone"', '"app_name", "Operit LC"')
    ])
    # The main activity label can override the application label on the launcher.
    activity = 'android:name=".ui.main.MainActivity"\n            android:exported="true"\n            android:label='
    edit(Path("app/src/main/AndroidManifest.xml"), [
        (activity + '"@string/app_name"', activity + '"@string/lc_launcher_name"')
    ])
    # v1.12.2 ships this string only in localized resources. Keep lintVital enabled.
    edit(Path("app/src/main/res/values/strings.xml"), [
        ("</resources>", '    <string name="lc_launcher_name">Operit LC</string>\n    <string name="follow_chat_model_for_all_functions">所有功能跟随当前聊天模型</string>\n</resources>')
    ])
    print(PACKAGE, code)


if __name__ == "__main__":
    configure(sys.argv[1])
