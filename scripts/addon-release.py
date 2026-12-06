#!/usr/bin/env python3
"""Stage, verify and activate immutable Home Assistant images. Standard library only."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent.parent
SOURCE_LABEL = "io.emu-connect.source-sha256"
IMAGE_INPUTS = (
    "Dockerfile", ".dockerignore", "package.json", "pnpm-lock.yaml",
    "pnpm-workspace.yaml", "tsconfig.json", "tsconfig.base.json", "VERSION",
    "artifacts/api-server", "artifacts/emu-connect", "lib", "scripts",
    "homeassistant/emu_connect", ".github/workflows/addon-images.yml",
)
IGNORED_PARTS = {
    "node_modules", ".git", ".cache", "dist", "data", "__pycache__",
    ".replit-artifact",
}
ACCEPT = ", ".join((
    "application/vnd.oci.image.index.v1+json",
    "application/vnd.docker.distribution.manifest.list.v2+json",
    "application/vnd.oci.image.manifest.v1+json",
    "application/vnd.docker.distribution.manifest.v2+json",
))


class ReleaseError(Exception):
    pass


def version_tuple(version):
    if not re.fullmatch(r"(0|[1-9]\d*)\.\d{2,}", version):
        raise ReleaseError("Home Assistant version must have the form 0.03")
    return tuple(map(int, version.split(".")))


def config_without_release(text):
    """Activation must not change the source fingerprint."""
    return re.sub(r"^(?:version|image):[^\n]*(?:\n|$)", "", text, flags=re.M)


def source_fingerprint(root=ROOT):
    digest = hashlib.sha256()
    files = []
    for name in IMAGE_INPUTS:
        target = root / name
        if not target.exists() or target.is_symlink():
            raise ReleaseError(f"Missing or symlinked image input: {name}")
        files.extend(target.rglob("*") if target.is_dir() else [target])
    for file in sorted(files):
        relative = file.relative_to(root)
        if (any(part in IGNORED_PARTS for part in relative.parts)
                or file.name.startswith(".env")
                or file.suffix in {".pyc", ".tsbuildinfo"}):
            continue
        if file.is_symlink():
            raise ReleaseError(f"Symlinks are not allowed in image inputs: {relative}")
        if not file.is_file():
            continue
        digest.update(relative.as_posix().encode() + b"\0")
        digest.update(hashlib.sha256(file.read_bytes()).digest())
    digest.update(b"config.yaml\0")
    digest.update(config_without_release((root / "config.yaml").read_text()).encode())
    return digest.hexdigest()


def metadata(repository, root=ROOT):
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
        raise ReleaseError("Invalid GitHub repository")
    version = (root / "VERSION").read_text().strip()
    major, revision = version_tuple(version)
    semver = f"{major}.0.{revision}"
    for name in ("package.json", "artifacts/api-server/package.json",
                 "artifacts/emu-connect/package.json"):
        if json.loads((root / name).read_text())["version"] != semver:
            raise ReleaseError(f"{name} must use version {semver}")
    if f"\n## {version}\n" not in (root / "CHANGELOG.md").read_text():
        raise ReleaseError("Release is missing from CHANGELOG.md")
    lock = (root / "pnpm-lock.yaml").read_text()
    for tarball in re.findall(r"""\btarball:\s*["']?([^\s,"'}]+)""", lock):
        url = urlsplit(tarball)
        if (url.scheme != "https" or url.netloc != "registry.npmjs.org"
                or url.query or url.fragment):
            raise ReleaseError("pnpm lock contains a non-portable package tarball")
    image = f"ghcr.io/{repository.lower()}"
    # Validate the active advertisement before spending time building images.
    render_config((root / "config.yaml").read_text(), version, image)
    return {"image": image, "version": version,
            "fingerprint": source_fingerprint(root)}


def fetch_json(url, headers=None):
    try:
        with urlopen(Request(url, headers=headers or {}), timeout=30) as response:
            body = response.read(4 * 1024 * 1024 + 1)
            if len(body) > 4 * 1024 * 1024:
                raise ReleaseError("Registry response exceeds size limit")
            return json.loads(body)
    except HTTPError as error:
        # Do not log anonymous bearer tokens, response bodies or signed URLs.
        raise ReleaseError(
            f"Anonymous image check failed (HTTP {error.code}). "
            "Make the GHCR package public and run the workflow again. "
            "config.yaml has NOT been activated."
        ) from None
    except (URLError, TimeoutError, ValueError):
        raise ReleaseError("Registry unavailable or response invalid. Configuration unchanged.") from None


def valid_digest(value):
    if not isinstance(value, str) or not re.fullmatch(r"sha256:[0-9a-f]{64}", value):
        raise ReleaseError("Invalid image digest")
    return value


def verify_public(meta, fetch=fetch_json):
    image_path = meta["image"].removeprefix("ghcr.io/")
    # Anonymous pull deliberately ignores GITHUB_TOKEN and Docker login.
    auth = fetch("https://ghcr.io/token?" + urlencode({
        "service": "ghcr.io", "scope": f"repository:{image_path}:pull",
    }))
    token = auth.get("token") or auth.get("access_token")
    if not isinstance(token, str) or not token:
        raise ReleaseError("No anonymous pull access. Make the GHCR package public.")
    headers = {"Authorization": f"Bearer {token}", "Accept": ACCEPT}
    base = f"https://ghcr.io/v2/{image_path}"
    index = fetch(f"{base}/manifests/{meta['version']}", headers)
    annotations = index.get("annotations") or {}
    if annotations.get(SOURCE_LABEL) != meta["fingerprint"]:
        raise ReleaseError("Image sources differ. Prepare a NEW version; never replace a release tag.")
    if annotations.get("org.opencontainers.image.version") != meta["version"]:
        raise ReleaseError("Multi-architecture version mismatch")
    platforms = {}
    for entry in index.get("manifests", []):
        platform = entry.get("platform") or {}
        if platform.get("os") == "linux" and platform.get("architecture") in {"amd64", "arm64"}:
            arch = platform["architecture"]
            if arch in platforms:
                raise ReleaseError(f"Duplicate architecture: {arch}")
            platforms[arch] = valid_digest(entry.get("digest"))
    if set(platforms) != {"amd64", "arm64"}:
        raise ReleaseError("Both linux/amd64 and linux/arm64 are required before activation")
    for arch, manifest_digest in platforms.items():
        manifest = fetch(f"{base}/manifests/{manifest_digest}", headers)
        config_digest = valid_digest((manifest.get("config") or {}).get("digest"))
        config = fetch(f"{base}/blobs/{config_digest}", headers)
        labels = (config.get("config") or {}).get("Labels") or {}
        if config.get("os") != "linux" or config.get("architecture") != arch:
            raise ReleaseError(f"Incorrect platform in {arch} image")
        expected_arch = "aarch64" if arch == "arm64" else "amd64"
        if (labels.get("io.hass.version") != meta["version"]
                or labels.get("io.hass.arch") != expected_arch
                or labels.get("io.hass.type") != "app"):
            raise ReleaseError(f"Incorrect Home Assistant labels in {arch} image")
        if str(labels.get("org.opencontainers.image.source", "")).lower() != f"https://github.com/{image_path}":
            raise ReleaseError(f"Incorrect repository label in {arch} image")


def render_config(text, version, image):
    target = version_tuple(version)
    if not re.fullmatch(r"ghcr\.io/[a-z0-9_.-]+/[a-z0-9_.-]+", image):
        raise ReleaseError("Invalid image reference")
    if len(re.findall(r"^version:.*$", text, flags=re.M)) != 1:
        raise ReleaseError("Expected one top-level version in config.yaml")
    if len(re.findall(r"^image:.*$", text, flags=re.M)) > 1:
        raise ReleaseError("Duplicate image in config.yaml")
    current = re.search(r'^version:[ \t]*"([^"\n]+)"[ \t]*$', text, flags=re.M)
    if not current or version_tuple(current[1]) > target:
        raise ReleaseError("Refusing to downgrade or replace an unrecognized version")
    text = re.sub(r"^image:[^\n]*(?:\n|$)", "", text, flags=re.M)
    return re.sub(r"^version:[^\n]*$", f'version: "{version}"\nimage: "{image}"',
                  text, flags=re.M)


def activate(meta, root=ROOT, fetch=fetch_json):
    # Validate the entire change, then verify public availability, THEN write.
    target = root / "config.yaml"
    rendered = render_config(target.read_text(), meta["version"], meta["image"])
    verify_public(meta, fetch)
    temporary = target.with_suffix(".yaml.tmp")
    temporary.write_text(rendered)
    temporary.replace(target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("metadata", "verify", "activate"))
    parser.add_argument("--repository", required=True)
    args = parser.parse_args()
    meta = metadata(args.repository)
    if args.command == "metadata":
        for key, value in meta.items():
            print(f"{key}={value}")
        return
    if args.command == "activate":
        activate(meta)
    else:
        verify_public(meta)
    print(f"Verified public AMD64/ARM64 image: {meta['image']}:{meta['version']}")


if __name__ == "__main__":
    try:
        main()
    except (ReleaseError, OSError, KeyError, TypeError, AttributeError, json.JSONDecodeError) as error:
        print(f"Release blocked: {error}", file=sys.stderr)
        sys.exit(1)
