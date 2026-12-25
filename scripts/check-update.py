"""Verify two public Operit LC APKs, including the stable signing identity."""
import argparse
import os
from pathlib import Path
import re
import subprocess
from stable import CERT, PACKAGE


def inspect(sdk, apk):
    def tool(name, *options):
        return subprocess.check_output([sdk / name, *options, apk.resolve()], text=True)
    info = tool("aapt", "dump", "badging")
    package = re.search(r"^package: name='([^']+)' versionCode='([0-9]+)'", info, re.M)
    if not package or package[1] != PACKAGE or "application-debuggable" in info:
        raise ValueError(f"{apk}: unexpected application ID or debug build")
    certificates = tool("apksigner", "verify", "--print-certs")
    digests = re.findall(r"^Signer #\d+ certificate SHA-256 digest: (\w+)$", certificates, re.M)
    if digests != [CERT]:
        raise ValueError(f"{apk}: signing certificate mismatch")
    tool("zipalign", "-c", "-P", "16", "4")
    print(apk.name, package[1], package[2], digests[0])
    return int(package[2])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path)
    parser.add_argument("new", type=Path)
    android = Path(os.environ.get("ANDROID_HOME", Path.home() / "Library/Android/sdk"))
    parser.add_argument("--sdk", type=Path, default=android / "build-tools/35.0.0")
    args = parser.parse_args()
    previous = inspect(args.sdk, args.previous)
    if inspect(args.sdk, args.new) <= previous:
        raise SystemExit("versionCode must increase")
    print("OK: same package and pinned certificate, higher versionCode and valid alignment")
