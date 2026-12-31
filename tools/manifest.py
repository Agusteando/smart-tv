"""Wrap a Windows application manifest in a Win32 .res file for Mono mcs."""
import struct
import sys
from pathlib import Path


def record(kind, name, data, flags=0):
    header = struct.pack("<IIHHHHIHHII", len(data), 32, 0xFFFF, kind,
                         0xFFFF, name, 0, flags, 0, 0, 0)
    return header + data + bytes(-len(data) % 4)


if __name__ == "__main__":
    manifest = Path("src/app.manifest").read_bytes()
    Path(sys.argv[1]).write_bytes(record(0, 0, b"") + record(24, 1, manifest, 0x30))
