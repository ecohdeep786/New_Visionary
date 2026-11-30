"""Private HTTP entry point for the FILE-01 inspection worker."""
import calendar
import datetime
import hashlib
import json
import os
import re
import signal
import socket
import struct
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SOCKET = "/tmp/visionary-clamd.sock"
MAX_FILE = 25 * 1024 * 1024
TYPES = {"application/pdf", "application/zip", "text/plain", "image/jpeg", "image/png"}
SLOT = threading.BoundedSemaphore(1)
CHILD_ENV = {"PATH": "/usr/local/bin:/usr/bin:/bin", "TZ": "UTC", "LANG": "C", "HOME": "/nonexistent"}


def command(operation, deadline, data=None):
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
        def timeout():
            left = deadline - time.monotonic()
            if left <= 0:
                raise TimeoutError()
            sock.settimeout(left)

        timeout()
        sock.connect(SOCKET)
        sock.sendall(b"z" + operation + b"\0")
        if data is not None:
            view = memoryview(data)
            for start in range(0, len(data), 65536):
                timeout()
                part = view[start:start + 65536]
                sock.sendall(struct.pack("!I", len(part)))
                sock.sendall(part)
            sock.sendall(b"\0\0\0\0")
        answer = bytearray()
        while len(answer) < 512:
            timeout()
            part = sock.recv(512 - len(answer))
            if not part:
                break
            answer.extend(part)
            if answer.endswith(b"\0"):
                return answer[:-1].decode("ascii")
        raise RuntimeError("Inspection reply unavailable")


def signatures(version):
    match = re.fullmatch(r"ClamAV (\d+\.\d+\.\d+)/(\d+)/(.+)", version.strip())
    if not match:
        raise RuntimeError("Unsupported scanner receipt")
    stamp = datetime.datetime.strptime(match[3], "%a %b %d %H:%M:%S %Y")
    epoch = calendar.timegm(stamp.timetuple())
    if not -60 <= time.time() - epoch <= 48 * 3600:
        raise RuntimeError("Signature refresh required")
    return {"engine": match[1], "definitions": int(match[2]), "definitionsAt": epoch}


def expansion(data, kind, deadline):
    if kind not in {"application/pdf", "application/zip"}:
        return "clean", 0, 0
    with subprocess.Popen([sys.executable, "-I", "/opt/inspection/parse.py", kind],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          start_new_session=True, env=CHILD_ENV) as proc:
        try:
            out, _ = proc.communicate(data, timeout=max(0.01, min(9, deadline - time.monotonic())))
            if proc.returncode != 0 or len(out) > 128:
                raise RuntimeError("Document parser unavailable")
            verdict, entries, count = json.loads(out)
            if verdict not in {"clean", "uninspectable", "parser_output_bound", "archive_entry_bound"}:
                raise RuntimeError("Invalid parser receipt")
            return verdict, entries, count
        finally:
            # Also terminate a document decoder left behind after a timed-out parser.
            if proc.returncode != 0:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass


def inspect(data, kind):
    deadline = time.monotonic() + 25
    before = signatures(command(b"VERSION", deadline))
    verdict = command(b"INSTREAM", deadline, data)
    entries, count = 0, 0
    if verdict == "stream: OK":
        result, entries, count = expansion(data, kind, deadline)
    elif re.fullmatch(r"stream: [ -~]+ FOUND", verdict):
        result = "uninspectable" if verdict.startswith(("stream: Heuristics.Limits.Exceeded", "stream: Heuristics.Encrypted")) else "infected"
    else:
        raise RuntimeError("Incomplete scan")
    if before != signatures(command(b"VERSION", deadline)):
        raise RuntimeError("Signatures changed during scan")
    return dict(version=1, digest=hashlib.sha256(data).hexdigest(), size=len(data), type=kind,
                verdict=result, archiveEntries=entries, parserOutputBytes=count, **before)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass  # No filenames, payloads, tokens or signatures in request logs.

    def reply(self, code, data=None):
        body = json.dumps(data).encode() if data is not None else b""
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path != "/ready":
            return self.reply(404)
        try:
            signatures(command(b"VERSION", time.monotonic() + 2))
        except (OSError, ValueError, RuntimeError):
            return self.reply(503)
        self.reply(200)

    def do_POST(self):
        if self.path != "/v1/inspect":
            return self.reply(404)
        kind = self.headers.get("Content-Type", "")
        lengths = self.headers.get_all("Content-Length") or []
        if kind not in TYPES or len(lengths) != 1 or not re.fullmatch(r"[1-9]\d{0,7}", lengths[0]) or self.headers.get("Transfer-Encoding"):
            return self.reply(400)
        size = int(lengths[0])
        if size > MAX_FILE:
            return self.reply(413)
        if not SLOT.acquire(blocking=False):
            return self.reply(429)
        try:
            deadline = time.monotonic() + 10
            data = bytearray()
            while len(data) < size:
                left = deadline - time.monotonic()
                if left <= 0:
                    return self.reply(408)
                self.connection.settimeout(left)
                chunk = self.rfile.read1(min(65536, size - len(data)))
                if not chunk:
                    return self.reply(400)
                data.extend(chunk)
            self.reply(200, inspect(data, kind))
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
            self.reply(503)
        finally:
            SLOT.release()


def main():
    # Images carry verified definitions. A cold restart can refresh an older image.
    try:
        signatures(subprocess.check_output(["clamscan", "--version"], text=True, timeout=5))
    except (ValueError, RuntimeError):
        subprocess.run(["freshclam", "--config-file=/opt/inspection/freshclam.conf", "--stdout"], check=True, timeout=160)
    clamd = subprocess.Popen(["clamd", "--config-file=/opt/inspection/clamd.conf"])
    updater = subprocess.Popen(["freshclam", "--config-file=/opt/inspection/freshclam.conf", "--daemon", "--foreground", "--stdout"])
    try:
        deadline = time.monotonic() + 100
        while True:
            if clamd.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("Scanner startup failed")
            try:
                signatures(command(b"VERSION", time.monotonic() + 2))
                break
            except OSError:
                time.sleep(0.3)
        ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8080"))), Handler).serve_forever()
    finally:
        updater.terminate()
        clamd.terminate()


if __name__ == "__main__":
    main()
