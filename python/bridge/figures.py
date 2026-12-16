"""Render inside MATLAB, keep only changed snapshots in a private session directory."""
import hashlib
import json
from pathlib import Path
import uuid
from environment import BridgeError


def image_digest(data):
    # Skip volatile ancillary chunks such as creation timestamps.
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise BridgeError("png")
    digest = hashlib.sha256()
    offset = 8
    while offset + 12 <= len(data):
        size = int.from_bytes(data[offset:offset+4], "big")
        chunk = data[offset+4:offset+8]
        if chunk in (b"IHDR", b"PLTE", b"tRNS", b"IDAT"):
            digest.update(data[offset+8:offset+8+size])
        offset += 12 + size
    return digest.digest()


class Figures:
    def __init__(self, eng, folder, dpi):
        self.eng = eng
        self.folder = Path(folder)
        self.dpi = max(72, min(300, int(dpi)))
        self.previous = {}
        self.before = set()
        eng.addpath(str(Path(__file__).resolve().parents[2] / "matlab"), nargout=0)
        eng.eval("set(groot,'DefaultFigureVisible','off')", nargout=0)

    def query(self, action, token):
        return json.loads(self.eng.feval("mlxbridge.figures", action, str(self.folder),
                                         token, float(self.dpi), nargout=1))

    def begin(self):
        self.before = {f["key"] for f in self.query("before", uuid.uuid4().hex)}

    def capture(self):
        token = uuid.uuid4().hex
        rows = self.query("capture", token)
        current = {}
        snapshots = []
        unchanged = []
        warnings = set()
        total = 0
        for row in rows:
            key = row["key"]
            if row["error"]:
                warnings.add(row["error"])
            if not row["file"]:
                continue
            path = self.folder / row["file"]
            if path.parent != self.folder or not path.name.startswith(token + "-") or path.is_symlink():
                raise BridgeError("path")
            keep = False
            try:
                size = path.stat().st_size
                if size > 32 * 1024**2 or total + size > 96 * 1024**2:
                    warnings.add("limit")
                    continue
                digest = image_digest(path.read_bytes())
                previous = self.previous.get(key)
                if key in self.before and previous and previous[0] == digest:
                    current[key] = previous
                    unchanged.append(previous[1])
                    continue
                current[key] = (digest, path.name)
                total += size
                snapshots.append(dict(key=key, label=row["label"], id=path.name))
                keep = True
            except OSError:
                warnings.add("export")
            finally:
                if not keep:
                    path.unlink(missing_ok=True)
        self.previous = current
        return dict(figures=snapshots, unchangedFigures=unchanged,
                    openFigures=[f["key"] for f in rows], issues=sorted(warnings))

    def show(self, key):
        if key not in self.previous:
            raise BridgeError("unavailable")
        return self.query("show", key)
