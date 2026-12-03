#!/usr/bin/env python3
"""删除 GHCR 容器包中除保留版本与 latest 之外的旧镜像版本。

用法: prune_ghcr.py <owner> <package> <keep-version> [repo]
令牌从环境变量 GH_TOKEN 或 GITHUB_TOKEN 读取。

说明：列出用户级包用 /users/{owner}/...，删除必须用 /user/...（认证用户本人），
仓库关联的包则走 /repos/{owner}/{repo}/...，因此两种路径都试一遍。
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


def list_versions(owner, package, repo, token):
    paths = [f"/users/{owner}/packages/container/{package}/versions?per_page=100"]
    if repo:
        paths.append(f"/repos/{owner}/{repo}/packages/container/{package}/versions?per_page=100")
    last = None
    for p in paths:
        try:
            return request(p, token=token) or []
        except urllib.error.HTTPError as e:
            last = e
    print(f"读取版本列表失败 {last.code}: {last.read().decode()[:200]}", file=sys.stderr)
    return None


def delete_version(owner, package, vid, repo, token):
    paths = [f"/user/packages/container/{package}/versions/{vid}"]
    if repo:
        paths.append(f"/repos/{owner}/{repo}/packages/container/{package}/versions/{vid}")
    last = None
    for p in paths:
        try:
            request(p, method="DELETE", token=token)
            return True, None
        except urllib.error.HTTPError as e:
            last = e
    return False, last


def main():
    if len(sys.argv) < 4:
        print(__doc__, file=sys.stderr)
        return 2
    owner, package, keep = sys.argv[1], sys.argv[2], sys.argv[3]
    repo = sys.argv[4] if len(sys.argv) > 4 else ""
    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN") or ""
    if not token:
        print("缺少 GH_TOKEN / GITHUB_TOKEN", file=sys.stderr)
        return 1

    versions = list_versions(owner, package, repo, token)
    if versions is None:
        return 1

    removed = 0
    for v in versions:
        tags = ((v.get("metadata") or {}).get("container") or {}).get("tags") or []
        if keep in tags or "latest" in tags:
            continue
        ok, err = delete_version(owner, package, v["id"], repo, token)
        if ok:
            print(f"删除 {','.join(tags) or '<无标签>'} (id={v['id']})")
            removed += 1
        else:
            print(
                f"删除 {','.join(tags) or '<无标签>'} 失败 {err.code}："
                "GHCR 包需关联到仓库，或改用带 delete:packages 的个人令牌，否则删除会被拒"
            )

    print(f"共删除 {removed} 个旧版本，保留 {keep} 与 latest")
    return 0


if __name__ == "__main__":
    sys.exit(main())
