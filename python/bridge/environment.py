"""Read installation metadata without creating an Engine session."""
import importlib.metadata
from pathlib import Path
import struct
import sys
import xml.etree.ElementTree as ET


def inspect_environment(expected=""):
    if struct.calcsize("P") != 8:
        raise RuntimeError("需要 64 位 Python")
    try:
        dist = importlib.metadata.distribution("matlabengine")
    except importlib.metadata.PackageNotFoundError as exc:
        raise RuntimeError("当前 Python 缺少 matlabengine，请设置 matlabLiveScript.pythonPath") from exc
    arch = Path(dist.locate_file("matlab/engine/_arch.txt"))
    if not arch.exists():
        raise RuntimeError("未找到 Engine 安装信息，请从 MATLAB 安装目录重新安装 matlabengine")
    lines = [s.strip() for s in arch.read_text().splitlines() if s.strip()]
    root = Path(lines[1]).resolve().parent.parent
    if expected and root != Path(expected).resolve():
        raise RuntimeError(f"Engine 绑定的 MATLAB 为 {root}，与配置目录不一致")
    info = ET.parse(root / "VersionInfo.xml")
    release = info.findtext("release")
    version = info.findtext("version", "").split(".")[:2]
    if version != dist.version.split(".")[:2]:
        raise RuntimeError("matlabengine 与 MATLAB 版本不匹配")
    if release == "R2025a" and not (3, 9) <= sys.version_info[:2] <= (3, 12):
        raise RuntimeError("R2025a 需要 Python 3.9–3.12，建议 3.11")
    return dict(python=sys.executable, version=sys.version.split()[0],
                engine=dist.version, root=str(root), release=release)


if __name__ == "__main__":
    import json
    try:
        print(json.dumps(inspect_environment(*sys.argv[1:]), ensure_ascii=False))
    except Exception as error:
        sys.exit(str(error))
