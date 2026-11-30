"""Count actual parser output in a bounded, offline Linux child process."""
import ctypes
import errno
import io
import json
import os
import resource
import subprocess
import sys
import zipfile

MAX_FILE = 25 * 1024 * 1024
MAX_OUTPUT = 50 * 1024 * 1024
MAX_ENTRIES = 1000
BLOCK = 64 * 1024


def isolate():
    resource.setrlimit(resource.RLIMIT_AS, (384 << 20, 384 << 20))
    resource.setrlimit(resource.RLIMIT_CPU, (6, 7))
    resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_OUTPUT, MAX_OUTPUT))
    resource.setrlimit(resource.RLIMIT_NOFILE, (64, 64))
    libc = ctypes.CDLL(None, use_errno=True)
    sec = ctypes.CDLL("libseccomp.so.2")
    sec.seccomp_init.argtypes = [ctypes.c_uint32]
    sec.seccomp_init.restype = ctypes.c_void_p
    sec.seccomp_syscall_resolve_name.argtypes = [ctypes.c_char_p]
    sec.seccomp_rule_add.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_uint]
    sec.seccomp_load.argtypes = sec.seccomp_release.argtypes = [ctypes.c_void_p]
    if libc.prctl(38, 1, 0, 0, 0) != 0:
        raise RuntimeError("Parser isolation unavailable")
    ctx = sec.seccomp_init(0x7fff0000)  # SCMP_ACT_ALLOW
    if not ctx:
        raise RuntimeError("Parser isolation unavailable")
    try:
        for name in (b"socket", b"socketpair", b"connect", b"io_uring_setup", b"ptrace", b"process_vm_readv", b"process_vm_writev"):
            nr = sec.seccomp_syscall_resolve_name(name)
            if nr >= 0 and sec.seccomp_rule_add(ctx, 0x00050000 | errno.EPERM, nr, 0) != 0:
                raise RuntimeError("Parser isolation unavailable")
        if sec.seccomp_load(ctx) != 0:
            raise RuntimeError("Parser isolation unavailable")
    finally:
        sec.seccomp_release(ctx)


class Rejected(Exception):
    pass


class Output:
    def __init__(self):
        self.size = 0
        self.entries = 0

    def entry(self):
        self.entries += 1
        if self.entries > MAX_ENTRIES:
            raise Rejected("archive_entry_bound")

    def count(self, data):
        self.size += len(data)
        if self.size > MAX_OUTPUT:
            raise Rejected("parser_output_bound")

    def pdf(self, data):
        self.entry()
        with os.fdopen(os.memfd_create("document", os.MFD_CLOEXEC), "w+b") as source:
            # The input has already been bounded. A memfd has no filesystem pathname.
            source.write(data)
            source.seek(0)
            with subprocess.Popen(["pdftotext", "-enc", "UTF-8", "-", "-"], stdin=source,
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as proc:
                try:
                    while chunk := proc.stdout.read(BLOCK):
                        self.count(chunk)
                    if proc.wait() != 0:
                        raise Rejected("uninspectable")
                finally:
                    if proc.poll() is None:
                        proc.kill()

    def archive(self, data, depth=0):
        if depth >= 12:
            raise Rejected("uninspectable")
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            for entry in archive.infolist():
                self.entry()
                if entry.flag_bits & 1:
                    raise Rejected("uninspectable")
                with archive.open(entry) as source:
                    first = source.read(BLOCK)
                    nested_pdf = first.startswith(b"%PDF-")
                    nested_zip = first.startswith((b"PK\x03\x04", b"PK\x05\x06"))
                    nested = bytearray() if nested_pdf or nested_zip else None
                    chunk = first
                    while chunk:
                        self.count(chunk)
                        if nested is not None:
                            nested.extend(chunk)
                        chunk = source.read(BLOCK)
                    if nested_pdf:
                        self.pdf(nested)
                    elif nested_zip:
                        self.archive(nested, depth + 1)


def main():
    isolate()
    data = sys.stdin.buffer.read(MAX_FILE + 1)
    if not data or len(data) > MAX_FILE:
        return 2
    output = Output()
    verdict = "clean"
    try:
        if sys.argv[1] == "application/pdf":
            output.pdf(data)
        elif sys.argv[1] == "application/zip":
            output.archive(data)
        else:
            return 2
    except Rejected as e:
        verdict = str(e)
    except (zipfile.BadZipFile, NotImplementedError, EOFError, ValueError):
        verdict = "uninspectable"
    print(json.dumps([verdict, output.entries, output.size]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
