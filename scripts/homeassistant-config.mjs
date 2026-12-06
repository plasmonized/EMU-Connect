// Manual packages must build locally, never pull the repository's active image.
export function localPackageConfig(config, version) {
  if (!/^(0|[1-9]\d*)\.\d{2,}$/.test(version)) {
    throw new Error("Ungültige EMU-Versionsnummer");
  }
  if ((config.match(/^version:.*$/gm) || []).length !== 1) {
    throw new Error("Genau eine Home-Assistant-Versionsangabe erwartet");
  }
  return config
    .replace(/^image:[^\n]*(?:\n|$)/gm, "")
    .replace(/^version:[^\n]*$/m, `version: "${version}"`);
}
