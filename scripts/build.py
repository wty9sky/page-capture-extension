#!/usr/bin/env python3
"""Chrome 扩展「打包与版本管理」脚本（纯标准库，零依赖）。

用法:
  python3 scripts/build.py                 # 打包为 dist/<name>-v<version>.zip
  python3 scripts/build.py --bump patch    # 版本号 +0.0.1 后打包
  python3 scripts/build.py --bump minor    # 版本号 +0.1.0 后打包
  python3 scripts/build.py --bump major    # 版本号 +1.0.0 后打包
  python3 scripts/build.py --version 1.2.0 # 设置指定版本后打包
  python3 scripts/build.py --no-pack       # 仅更新版本，不打包
  python3 scripts/build.py --crx           # 额外生成 .crx（需本机 Chrome）
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST_PATH = os.path.join(ROOT, "manifest.json")
DIST_DIR = os.path.join(ROOT, "dist")

# 打包进 zip 的顶层条目（zip 根目录需直接包含 manifest.json）
INCLUDE = ["manifest.json", "src", "icons"]
EXCLUDE_NAMES = {".DS_Store", "Thumbs.db", "__pycache__", ".git"}


def load_manifest():
    with open(MANIFEST_PATH, encoding="utf-8") as f:
        return json.load(f)


def save_manifest(data):
    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")


def bump_version(cur, part):
    """cur 形如 '1.2.3' 或 '1.2.3.4'，part ∈ {major, minor, patch}"""
    nums = [int(x) for x in str(cur).split(".")]
    while len(nums) < 3:
        nums.append(0)
    if part == "major":
        nums[0] += 1
        nums[1] = 0
        nums[2] = 0
    elif part == "minor":
        nums[1] += 1
        nums[2] = 0
    elif part == "patch":
        nums[2] += 1
    else:
        raise ValueError("未知的版本级别: %s" % part)
    # 第 3 段之后的额外段（如第 4 段）重置为 0，并保持段数一致
    for i in range(3, len(nums)):
        nums[i] = 0
    return ".".join(str(n) for n in nums)


def should_exclude(name):
    if name in EXCLUDE_NAMES:
        return True
    if name.startswith("."):
        return True
    if name.endswith((".pem", ".pyc", ".zip", ".crx")):
        return True
    return False


def pack_zip(version):
    os.makedirs(DIST_DIR, exist_ok=True)
    slug = os.path.basename(ROOT)
    out = os.path.join(DIST_DIR, "%s-v%s.zip" % (slug, version))

    count = 0
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for item in INCLUDE:
            full = os.path.join(ROOT, item)
            if not os.path.exists(full):
                print("[警告] 缺少条目: %s" % item)
                continue
            if os.path.isdir(full):
                for dirpath, dirnames, filenames in os.walk(full):
                    dirnames[:] = [d for d in dirnames if not should_exclude(d)]
                    for fn in filenames:
                        if should_exclude(fn):
                            continue
                        fp = os.path.join(dirpath, fn)
                        arc = os.path.relpath(fp, ROOT)
                        z.write(fp, arc)
                        count += 1
            else:
                z.write(full, item)
                count += 1

    size = os.path.getsize(out)
    print("已生成: %s (%d 个文件, %.2f KB)" % (out, count, size / 1024.0))
    return out


def find_chrome():
    candidates = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium-browser",
        "/usr/bin/chromium",
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    ]
    for c in candidates:
        if os.path.isfile(c):
            return c
    found = shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("chrome")
    return found


def pack_crx(version):
    chrome = find_chrome()
    if not chrome:
        print("[跳过] 未找到 Chrome，无法生成 .crx")
        return None
    key_path = os.path.join(ROOT, "key.pem")
    cmd = [chrome, "--pack-extension=%s" % ROOT]
    if os.path.isfile(key_path):
        cmd.append("--pack-extension-key=%s" % key_path)

    print("正在生成 .crx（首次会生成 key.pem 私钥，请妥善保存）…")
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print("[跳过] .crx 生成失败: %s" % (r.stderr or r.stdout).strip())
        return None

    # Chrome 会把产物写到 ROOT 同级：<ROOT>.crx / <ROOT>.pem
    crx_src = ROOT + ".crx"
    pem_src = ROOT + ".pem"
    if not os.path.isfile(crx_src):
        print("[跳过] 未找到 .crx 产物")
        return None

    if os.path.isfile(pem_src) and not os.path.isfile(key_path):
        shutil.move(pem_src, key_path)
        print("已保存私钥: %s" % os.path.relpath(key_path, ROOT))

    os.makedirs(DIST_DIR, exist_ok=True)
    slug = os.path.basename(ROOT)
    crx_dst = os.path.join(DIST_DIR, "%s-v%s.crx" % (slug, version))
    shutil.move(crx_src, crx_dst)
    print("已生成: %s" % crx_dst)
    return crx_dst


def main():
    parser = argparse.ArgumentParser(description="Chrome 扩展打包与版本管理")
    parser.add_argument("--bump", choices=["major", "minor", "patch"], help="递增版本号")
    parser.add_argument("--version", dest="version", help="直接设置版本号（如 1.2.0）")
    parser.add_argument("--no-pack", action="store_true", help="只更新版本，不打包")
    parser.add_argument("--crx", action="store_true", help="额外生成 .crx（需本机 Chrome）")
    args = parser.parse_args()

    manifest = load_manifest()
    old = manifest.get("version", "0.0.0")

    if args.version:
        new = args.version
    elif args.bump:
        new = bump_version(old, args.bump)
    else:
        new = old

    if new != old:
        manifest["version"] = new
        save_manifest(manifest)
        print("版本更新: %s -> %s" % (old, new))
    else:
        print("当前版本: %s" % old)

    if args.no_pack:
        print("已跳过打包（--no-pack）。")
        return

    pack_zip(new)
    if args.crx:
        pack_crx(new)


if __name__ == "__main__":
    main()
