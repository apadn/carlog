#!/usr/bin/env python3
"""删除 GHCR 容器包中除保留版本与 latest 之外的旧镜像版本。

用法: prune_ghcr.py <owner> <package> <keep-version>
令牌从环境变量 GH_TOKEN 或 GITHUB_TOKEN 读取。
"""
import json
import os
import sys
import urllib.error
import urllib.request

API = "https://api.github.com"


def request(path, method="GET", token=""):
    req = urllib.request.Request(
        API + path,
        method=method,
        headers={
            "Authorization": "token " + token,
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    with urllib.request.urlopen(req) as r:
        body = r.read()
        return json.loads(body) if body else None


def main():
    if len(sys.argv) < 4:
        print(__doc__, file=sys.stderr)
        return 2
    owner, package, keep = sys.argv[1], sys.argv[2], sys.argv[3]
    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN") or ""
    if not token:
        print("缺少 GH_TOKEN / GITHUB_TOKEN", file=sys.stderr)
        return 1

    base = f"/users/{owner}/packages/container/{package}/versions"
    try:
        versions = request(base + "?per_page=100", token=token) or []
    except urllib.error.HTTPError as e:
        print(f"读取版本列表失败 {e.code}: {e.read().decode()[:200]}", file=sys.stderr)
        return 1

    removed = 0
    for v in versions:
        tags = ((v.get("metadata") or {}).get("container") or {}).get("tags") or []
        if keep in tags or "latest" in tags:
            continue
        print(f"删除 {','.join(tags) or '<无标签>'} (id={v['id']})")
        try:
            request(f"{base}/{v['id']}", method="DELETE", token=token)
            removed += 1
        except urllib.error.HTTPError as e:
            print(f"  失败 {e.code}: {e.read().decode()[:160]}")

    print(f"共删除 {removed} 个旧版本，保留 {keep} 与 latest")
    return 0


if __name__ == "__main__":
    sys.exit(main())
