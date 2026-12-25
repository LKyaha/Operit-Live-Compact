"""Give the unsigned Clone a persistent identity and a monotonic Android version."""
from pathlib import Path
import json
import sys
from clone import ROOT, edit

PACKAGE = "com.ai.assistance.operit.livecompact"
CERT = "f329549b02f01004b457ebb995f39e26456c6aa21bf726b8257254b0af936750"


def configure(run):
    code = 100000 + int(run)
    if not 100000 < code <= 2100000000:
        raise ValueError("invalid build number")
    plugin = json.loads((ROOT / "manifest.json").read_text())["version"]
    edit(Path("app/build.gradle.kts"), [
        ("versionCode = 51", f"versionCode = {code}"),
        ('versionName = "1.12.2"', f'versionName = "1.12.2-lc{plugin}.{code}"'),
        ('''            applicationIdSuffix = ".clone"
            if (releaseSigningConfig != null) {
                signingConfig = releaseSigningConfig
            }''', '''            applicationIdSuffix = ".livecompact"
            isDebuggable = false
            signingConfig = null'''),
        ('"app_name", "Operit Clone"', '"app_name", "Operit LC"')
    ])
    print(PACKAGE, code)


if __name__ == "__main__":
    configure(sys.argv[1])
