#!/usr/bin/env python3
"""Extract a version's section from CHANGELOG.md for GitHub Release notes.

Usage:
  python3 scripts/release_notes.py 1.1.0            # prints the section body
  python3 scripts/release_notes.py v1.1.0 CHANGELOG.md
"""
import re
import sys


def main():
    if len(sys.argv) < 2:
        print("usage: release_notes.py <version> [changelog]", file=sys.stderr)
        sys.exit(1)
    version = sys.argv[1].lstrip("vV")
    path = sys.argv[2] if len(sys.argv) > 2 else "CHANGELOG.md"
    try:
        with open(path, encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return
    pattern = r"^##\s+\[?" + re.escape(version) + r"\]?.*?$\n(.*?)(?=^##\s+\[|\Z)"
    m = re.search(pattern, text, re.M | re.S)
    if m:
        sys.stdout.write(m.group(1).strip() + "\n")


if __name__ == "__main__":
    main()
