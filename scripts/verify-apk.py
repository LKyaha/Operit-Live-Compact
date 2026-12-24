"""Inspect a downloaded Clone without installing it. Run apksigner separately."""
import hashlib
import io
import json
from pathlib import Path
import re
import sys
import zipfile

from clone import CONTAINERS, PACKAGES, ROOT


def verify(apk_path):
    prefix = "assets/packages/"
    with zipfile.ZipFile(apk_path) as apk:
        for name in sorted(set(PACKAGES) - CONTAINERS.keys()):
            data = apk.read(prefix + name + ".js").decode("utf-8-sig")
            if not re.search(r'(?m)^\s*"?name"?\s*:\s*["\']?' + re.escape(name) + r'\b', data[:2500]):
                raise ValueError("unexpected metadata: " + name)
        for directory, name in zip(("apktool", "plan_mode", "live_compact"), CONTAINERS):
            with zipfile.ZipFile(io.BytesIO(apk.read(prefix + directory + ".toolpkg"))) as pkg:
                manifest = json.loads(pkg.read("manifest.json"))
                if manifest["toolpkg_id"] != CONTAINERS[name]:
                    raise ValueError(name)
                sub = next(t for t in manifest["subpackages"] if t["id"] == name)
                if not pkg.read(sub["entry"]):
                    raise ValueError("empty entry: " + name)
                if name == "live_compact":
                    for source in pkg.namelist():
                        if not re.fullmatch(r"(?:vendor/)?[\w.-]+", source) or source in (".", ".."):
                            raise ValueError(source)
                        if pkg.read(source) != (ROOT / source).read_bytes():
                            raise ValueError("different source: " + source)
                    print("Live Compact", manifest["version"])
        markers = {"代码助手", "live_compact_clone_seed_v1", "lcContinuation",
                   "ea52084b-c162-4996-a83b-0078c67ef490"}
        for item in apk.namelist():
            if re.fullmatch(r"classes\d*\.dex", item):
                raw = apk.read(item)
                markers = {m for m in markers if m.encode() not in raw}
        if markers:
            raise ValueError("Missing DEX constants: " + repr(markers))
        print("Package metadata and Clone DEX markers verified:", len(PACKAGES))
    with apk_path.open("rb") as stream:
        digest = hashlib.sha256()
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
        print("SHA256", digest.hexdigest())


if __name__ == "__main__":
    verify(Path(sys.argv[1]))
