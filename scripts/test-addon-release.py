#!/usr/bin/env python3
"""Fast offline tests: no registry calls, Docker or user configuration."""
import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location(
    "addon_release", Path(__file__).with_name("addon-release.py"))
release = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(release)


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        directories = {
            "artifacts/api-server", "artifacts/emu-connect", "lib", "scripts",
            "homeassistant/emu_connect",
        }
        for name in release.IMAGE_INPUTS:
            self.write(f"{name}/fixture.txt" if name in directories else name, "input\n")
        self.write("VERSION", "0.03\n")
        self.write("CHANGELOG.md", "# Changes\n\n## 0.03\n\nPrepared release.\n")
        for name in ("package.json", "artifacts/api-server/package.json",
                     "artifacts/emu-connect/package.json"):
            self.write(name, json.dumps({"version": "0.0.3"}))
        self.write("pnpm-lock.yaml", "lockfileVersion: '9.0'\n")
        self.original = 'name: "EMU Connect"\nversion: "0.02"\nslug: emu_connect\noptions:\n  mqtt_host: ""\n'
        self.write("config.yaml", self.original)
        self.meta = release.metadata("plasmonized/EMU-Connect", self.root)
        self.calls = []
        self.digests = ["sha256:" + letter * 64 for letter in "abcd"]
        self.index = {
            "annotations": {
                release.SOURCE_LABEL: self.meta["fingerprint"],
                "org.opencontainers.image.version": "0.03",
            },
            "manifests": [
                {"digest": self.digests[0], "platform": {"os": "linux", "architecture": "amd64"}},
                {"digest": self.digests[1], "platform": {"os": "linux", "architecture": "arm64"}},
            ],
        }
        self.configs = {}
        for arch, digest in zip(("amd64", "arm64"), self.digests[2:]):
            self.configs[digest] = {
                "os": "linux", "architecture": arch, "config": {"Labels": {
                    "io.hass.version": "0.03", "io.hass.type": "app",
                    "io.hass.arch": "aarch64" if arch == "arm64" else arch,
                    "org.opencontainers.image.source": "https://github.com/plasmonized/EMU-Connect",
                }},
            }

    def write(self, name, content):
        target = self.root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content)

    def fetch(self, url, headers=None):
        self.calls.append((url, headers))
        if url.startswith("https://ghcr.io/token?"):
            self.assertIsNone(headers)
            return {"token": "offline-fixture"}
        self.assertEqual(headers["Authorization"], "Bearer offline-fixture")
        name = url.rsplit("/", 1)[1]
        if name == "0.03":
            return copy.deepcopy(self.index)
        if name in self.digests[:2]:
            return {"config": {"digest": self.digests[self.digests.index(name) + 2]}}
        return copy.deepcopy(self.configs[name])

    def assertBlocked(self):
        with self.assertRaises(release.ReleaseError):
            release.activate(self.meta, self.root, self.fetch)
        self.assertEqual((self.root / "config.yaml").read_text(), self.original)
        self.assertFalse((self.root / "config.yaml.tmp").exists())

    def test_metadata_uses_staged_version_and_lowercase_image(self):
        self.assertEqual(self.meta["version"], "0.03")
        self.assertEqual(self.meta["image"], "ghcr.io/plasmonized/emu-connect")
        self.assertEqual((self.root / "config.yaml").read_text(), self.original)

    def test_metadata_blocks_missing_changelog(self):
        self.write("CHANGELOG.md", "# Nothing here\n")
        with self.assertRaises(release.ReleaseError):
            release.metadata("plasmonized/EMU-Connect", self.root)

    def test_metadata_blocks_mismatched_packages(self):
        self.write("artifacts/api-server/package.json", '{"version":"0.0.2"}')
        with self.assertRaises(release.ReleaseError):
            release.metadata("plasmonized/EMU-Connect", self.root)

    def test_metadata_blocks_private_tarballs(self):
        self.write("pnpm-lock.yaml", "resolution: {tarball: https://internal.invalid/pkg.tgz}\n")
        with self.assertRaises(release.ReleaseError):
            release.metadata("plasmonized/EMU-Connect", self.root)

    def test_rejects_repository_injection(self):
        for repository in ("a/b\nimage=evil", "a/b/c", "", "a/$bad"):
            with self.subTest(repository=repository), self.assertRaises(release.ReleaseError):
                release.metadata(repository, self.root)

    def test_success_activates_atomically_and_is_idempotent(self):
        release.activate(self.meta, self.root, self.fetch)
        changed = (self.root / "config.yaml").read_text()
        self.assertIn('version: "0.03"\nimage: "ghcr.io/plasmonized/emu-connect"', changed)
        self.assertEqual(release.config_without_release(changed),
                         release.config_without_release(self.original))
        self.assertFalse((self.root / "config.yaml.tmp").exists())
        release.activate(self.meta, self.root, self.fetch)
        self.assertEqual((self.root / "config.yaml").read_text(), changed)
        # Activation-only commit is safe to retry without republishing images.
        self.assertEqual(release.metadata("plasmonized/EMU-Connect", self.root), self.meta)

    def test_anonymous_check_ignores_workflow_token(self):
        with patch.dict("os.environ", {"GITHUB_TOKEN": "not-used"}):
            release.verify_public(self.meta, self.fetch)
        self.assertEqual(len(self.calls), 6)
        self.assertIn("repository%3Aplasmonized%2Femu-connect%3Apull", self.calls[0][0])

    def test_private_or_unavailable_registry_does_not_activate(self):
        def fail(*_args):
            raise release.ReleaseError("Registry unavailable")
        with self.assertRaises(release.ReleaseError):
            release.activate(self.meta, self.root, fail)
        self.assertEqual((self.root / "config.yaml").read_text(), self.original)

    def test_no_anonymous_token(self):
        def no_token(*_args):
            return {}
        with self.assertRaises(release.ReleaseError):
            release.activate(self.meta, self.root, no_token)
        self.assertEqual((self.root / "config.yaml").read_text(), self.original)

    def test_missing_architecture(self):
        self.index["manifests"].pop()
        self.assertBlocked()

    def test_duplicate_architecture(self):
        self.index["manifests"].append(copy.deepcopy(self.index["manifests"][0]))
        self.assertBlocked()

    def test_wrong_image_fingerprint(self):
        self.index["annotations"][release.SOURCE_LABEL] = "other-sources"
        self.assertBlocked()

    def test_wrong_index_version(self):
        self.index["annotations"]["org.opencontainers.image.version"] = "0.02"
        self.assertBlocked()

    def test_bad_digest(self):
        self.index["manifests"][0]["digest"] = "../../invalid"
        self.assertBlocked()

    def test_wrong_architecture_config(self):
        self.configs[self.digests[3]]["architecture"] = "amd64"
        self.assertBlocked()

    def test_missing_or_wrong_labels(self):
        labels = self.configs[self.digests[3]]["config"]["Labels"]
        for key, value in list(labels.items()):
            with self.subTest(label=key):
                labels[key] = "wrong"
                self.assertBlocked()
                labels[key] = value

    def test_config_rejects_duplicates_unknown_versions_and_downgrade(self):
        for text in ('version: "0.02"\nversion: "0.03"\n',
                     'version: "0.02"\nimage: x\nimage: y\n',
                     'version: "0.3"\n', 'version: "0.04"\n', "slug: emu_connect\n"):
            with self.subTest(text=text), self.assertRaises(release.ReleaseError):
                release.render_config(text, "0.03", self.meta["image"])
        # Compare numerically, not decimal numbers or lexical strings.
        self.assertIn('version: "0.10"', release.render_config(
            'version: "0.09"\n', "0.10", self.meta["image"]))

    def test_config_rejects_image_injection(self):
        with self.assertRaises(release.ReleaseError):
            release.render_config(self.original, "0.03", "ghcr.io/a/b\nslug: other")

    def test_fingerprint_ignores_outputs_and_local_data(self):
        for name in ("artifacts/api-server/data/emu-config.json",
                     "artifacts/emu-connect/dist/public/index.html",
                     "scripts/node_modules/ignored.js", "scripts/__pycache__/ignored.pyc",
                     "lib/.env", "lib/x.tsbuildinfo"):
            self.write(name, "must not affect fingerprint")
        self.assertEqual(release.source_fingerprint(self.root), self.meta["fingerprint"])

    def test_source_and_nonrelease_config_changes_affect_fingerprint(self):
        self.write("artifacts/api-server/fixture.txt", "changed")
        self.assertNotEqual(release.source_fingerprint(self.root), self.meta["fingerprint"])
        self.write("artifacts/api-server/fixture.txt", "input\n")
        self.write("config.yaml", self.original + "ingress_port: 8099\n")
        self.assertNotEqual(release.source_fingerprint(self.root), self.meta["fingerprint"])

    def test_symlinked_inputs_are_rejected(self):
        link = self.root / "lib/link"
        link.symlink_to(self.root / "VERSION")
        with self.assertRaises(release.ReleaseError):
            release.source_fingerprint(self.root)


if __name__ == "__main__":
    unittest.main(verbosity=2)
