"""Read installation metadata without creating an Engine session."""
import importlib.metadata
from pathlib import Path
import struct
import sys
import xml.etree.ElementTree as ET


class BridgeError(Exception):
    def __init__(self, key, *params):
        super().__init__(key)
        self.key = key
        self.params = list(params)


def inspect_environment(expected=""):
    if struct.calcsize("P") != 8:
        raise BridgeError("python64")
    try:
        dist = importlib.metadata.distribution("matlabengine")
    except importlib.metadata.PackageNotFoundError as exc:
        raise BridgeError("engineMissing") from exc
    arch = Path(dist.locate_file("matlab/engine/_arch.txt"))
    if not arch.exists():
        raise BridgeError("metadata")
    lines = [s.strip() for s in arch.read_text().splitlines() if s.strip()]
    root = Path(lines[1]).resolve().parent.parent
    if expected and root != Path(expected).resolve():
        raise BridgeError("root", str(root))
    info = ET.parse(root / "VersionInfo.xml")
    release = info.findtext("release")
    version = info.findtext("version", "").split(".")[:2]
    if version != dist.version.split(".")[:2]:
        raise BridgeError("version")
    if release in ("R2024b", "R2025a") and not (3, 9) <= sys.version_info[:2] <= (3, 12):
        raise BridgeError("pythonVersion")
    return dict(python=sys.executable, version=sys.version.split()[0],
                engine=dist.version, root=str(root), release=release)


if __name__ == "__main__":
    import json
    try:
        print(json.dumps(inspect_environment(*sys.argv[1:]), ensure_ascii=False))
    except BridgeError as error:
        print(json.dumps(dict(error=vars(error))))
    except Exception as error:
        sys.exit(str(error))
