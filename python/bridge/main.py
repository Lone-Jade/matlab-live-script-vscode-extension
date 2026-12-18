"""One private MATLAB session per process. Only the main thread calls Engine."""
import io
import json
import os
from pathlib import Path
from queue import Empty, Queue
import sys
import threading
import uuid
from contextlib import ExitStack
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parent))
from environment import BridgeError, inspect_environment
from figures import Figures

wire = sys.stdout
sys.stdout = sys.stderr


def reply(request, result=None, error=None):
    data = dict(jsonrpc="2.0", id=request.get("id"))
    if error is not None:
        data["error"] = dict(code=-32000, message=str(error)[:4096])
        if isinstance(error, BridgeError):
            data["error"].update(vars(error))
    else:
        data["result"] = result
    print(json.dumps(data, ensure_ascii=True), file=wire, flush=True)


def read_requests(queue):
    # Read raw bytes so teardown never waits for a blocked buffered stdin lock.
    buf = bytearray()
    try:
        while chunk := os.read(0, 65536):
            buf.extend(chunk)
            while (end := buf.find(b"\n")) >= 0:
                request = json.loads(bytes(buf[:end]))
                del buf[:end + 1]
                queue.put(request)
            if len(buf) > 64 * 1024 * 1024:
                break
    finally:
        queue.put({"method": "shutdown"})


class Output(io.StringIO):
    truncated = False

    def write(self, text):
        available = max(0, 100_000 - self.tell())
        if available:
            super().write(text[:available])
        if len(text) > available:
            self.truncated = True
        return len(text)


def variables(eng):
    rows = json.loads(eng.eval("builtin('jsonencode',builtin('whos'))", nargout=1))
    if isinstance(rows, dict):
        rows = [rows]
    summary = []
    for row in rows[:500]:
        name, kind, size = row["name"], row["class"], row["size"]
        value = ""
        if len(summary) < 100 and ((size == [1, 1] and kind in
                ("double", "single", "logical", "int32", "uint32", "int64", "uint64"))
                or (kind == "char" and row["bytes"] <= 160)):
            try:
                value = str(eng.workspace[name])[:80]
            except Exception:
                pass
        summary.append(dict(name=name, kind=kind, size="×".join(map(str, size)),
                            bytes=row["bytes"], value=value))
    return dict(variables=summary, total=len(rows))


def page(eng, args):
    name, row, col = args["name"], args["row"], args["col"]
    if (not isinstance(name, str) or not name.isidentifier()
            or not all(type(i) is int and 1 <= i < 2**53 for i in (row, col))):
        raise BridgeError("invalidPage")
    rows = json.loads(eng.eval("builtin('jsonencode',builtin('whos'))", nargout=1))
    if isinstance(rows, dict):
        rows = [rows]
    var = next((v for v in rows[:500] if v["name"] == name), None)
    if not var:
        raise BridgeError("missingVariable")
    if len(var["size"]) > 2 or var["class"] not in {
            "double", "single", "logical", "table", "string", "char", "cell",
            "datetime", "duration", "categorical", "int8", "int16", "int32",
            "int64", "uint8", "uint16", "uint32", "uint64"}:
        return dict(summary=True, kind=var["class"], size="×".join(map(str, var["size"])))
    return json.loads(eng.feval("mlxbridge.page", name, float(row), float(col), nargout=1))


def analyze_code(eng, source):
    if not isinstance(source, str) or len(source.encode("utf-8")) > 4 * 1024**2:
        raise BridgeError("limit")
    with TemporaryDirectory(dir=sys.argv[1], prefix="analysis-") as folder:
        file = Path(folder) / "MlxAnalysis.m"
        file.write_text(source, encoding="utf-8", newline="\n")
        result = eng.feval("mlxbridge.analyze", str(file), nargout=1,
                           stdout=Output(), stderr=Output())
        return json.loads(result)


def execution_source(eng, args, cleanup):
    source = args["source"]
    functions = args.get("functions")
    if not functions:
        return source
    # Invoking a script by name keeps the base workspace and the current
    # directory. run(absolutePath) would change the script's working directory.
    folder = cleanup.enter_context(TemporaryDirectory(dir=sys.argv[1]))
    name = "mlxcell_" + uuid.uuid4().hex
    script = source + "\nreturn;\n" + functions + "\n"
    if args.get("documentPath") and "mfilename" in script:
        # Limit the override to this script, including calls from its helpers.
        # Encode path data as UTF-16 code units, never MATLAB source text.
        path = Path(args["documentPath"]).with_suffix("")
        def literal(value):
            data = value.encode("utf-16-le")
            return "char([" + " ".join(str(lo + 256*hi) for lo, hi in zip(data[::2], data[1::2])) + "])"
        script += f"""
function value = mfilename(option)
    if nargin == 0
        value = {literal(path.name)};
    elseif strcmp(option, 'fullpath')
        value = {literal(str(path))};
    else
        value = builtin('mfilename', option);
    end
end
"""
    (Path(folder) / (name + ".m")).write_text(script, encoding="utf-8")
    eng.addpath(folder, "-end", nargout=0)
    cleanup.callback(eng.rmpath, folder, nargout=0)
    return name


def serve():
    queue = Queue()
    threading.Thread(target=read_requests, args=(queue,), daemon=True).start()
    eng = active = None
    try:
        while True:
            if active and future.done():
                result = dict(status="success")
                try:
                    future.result()
                except Exception as exc:
                    if interrupted and (future.cancelled() or type(exc).__name__ in ("CancelledError", "InterruptedError")):
                        result = dict(status="cancelled")
                    else:
                        message = str(exc)
                        result = dict(status="failed", error=message[:8192], truncated=len(message) > 8192)
                finally:
                    cleanup.close()
                result.update(stdout=out.getvalue(), stderr=err.getvalue(),
                              truncated=out.truncated or err.truncated or result.get("truncated", False))
                try:
                    result.update(figures.capture())
                except Exception as exc:
                    print(exc, file=sys.stderr)
                    result.update(issues=["export"], openFigures=[])
                reply(active, result)
                active = None
            try:
                req = queue.get(timeout=0.04 if active else None)
            except Empty:
                continue
            try:
                method = req["method"]
                args = req.get("params", {})
                if method == "shutdown":
                    if active:
                        future.cancel()
                    break
                if method == "interrupt":
                    ok = bool(active and active["params"]["executionId"] == args["executionId"]
                              and future.cancel())
                    if ok:
                        interrupted = True
                    reply(req, dict(accepted=ok))
                    continue
                if active:
                    raise BridgeError("busy")
                if method == "connect":
                    if eng is not None:
                        raise BridgeError("connected")
                    info = inspect_environment(args.get("root", ""))
                    import matlab.engine
                    eng = matlab.engine.start_matlab()
                    if (Path(eng.matlabroot()).resolve() != Path(info["root"])
                            or "R" + eng.version("-release") != info["release"]):
                        raise BridgeError("wrongRoot")
                    eng.cd(args["directory"], nargout=0)
                    figures = Figures(eng, sys.argv[1], sys.argv[2])
                    reply(req, dict(release=info["release"], directory=eng.pwd()))
                elif method == "getStatus":
                    reply(req, dict(connected=eng is not None))
                elif eng is None:
                    raise BridgeError("offline")
                elif method == "execute":
                    try:
                        figures.begin()
                    except Exception:
                        figures.before = set()
                    interrupted = False
                    out, err = Output(), Output()
                    cleanup = ExitStack()
                    try:
                        source = execution_source(eng, args, cleanup)
                        future = eng.eval(source, nargout=0, background=True,
                                          stdout=out, stderr=err)
                    except Exception:
                        cleanup.close()
                        raise
                    active = req
                elif method == "showFigure":
                    reply(req, figures.show(args["key"]))
                elif method == "analyzeCode":
                    reply(req, analyze_code(eng, args["source"]))
                elif method == "page":
                    reply(req, page(eng, args))
                elif method == "getWorkspace":
                    reply(req, variables(eng))
                elif method == "getCurrentDirectory":
                    reply(req, eng.pwd())
                elif method == "setCurrentDirectory":
                    eng.cd(args["directory"], nargout=0)
                    reply(req, eng.pwd())
                elif method == "disconnect":
                    eng.quit()
                    eng = None
                    reply(req, True)
                else:
                    raise BridgeError("unknown")
            except Exception as exc:
                reply(req, error=exc)
    finally:
        if eng is not None:
            try:
                if active:
                    cleanup.close()
            finally:
                eng.quit()


if __name__ == "__main__":
    serve()
