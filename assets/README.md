# Brand icons

The three Icon Composer projects are the source of truth for full application icons:

- `dev/app-icon.icon`
- `nightly/app-icon.icon`
- `prod/app-icon.icon`

Each project uses `text.svg` for the ChatAndCode mark and `background.svg` when the background is a vector layer. Additional layers use semantic names that describe their role and placement.

Run `vp run icons:export` from the repository root to regenerate the tracked iOS, Linux, Windows, and web assets. The development web exports are also copied to `apps/web/public` for the browser favicon, web app manifest icons, and splash screen. Run `vp run icons:check` to verify that the generated assets and public copies match their sources without changing files.

Exporting requires Icon Composer 2 or newer on macOS. The script selects the newest compatible exporter from Xcode or a standalone Icon Composer installation and pins design generation 26. Set `ICON_COMPOSER_TOOL` to the full path of `Icon Composer.app/Contents/Executables/ictool` to override automatic discovery.

## macOS exports

Icon Composer's command-line exporter does not expose the `macOS pre-Tahoe` preset, and since
Xcode 27 the GUI preset no longer applies the classic safe area either: both produce a full-bleed
1024×1024 rounded square. The desktop app needs the classic shape, so the export script leaves the
tracked macOS PNGs unchanged and prints a reminder after every run.

After changing an Icon Composer project, rebuild the three macOS PNGs from a plain `macOS` export
(Appearance `Default`, 1024pt, 1×, design generation 26, from `ictool` or the GUI) by composing it
into the classic frame. This is the one place a generated PNG is post-processed, because no
shipping tool produces the frame any more:

- Body: the export scaled to 824×824 (Lanczos) and placed at (100, 100) on a transparent
  1024×1024 canvas.
- Shadow, under the body: the body's own silhouette in black, dropped 10 px, Gaussian blur
  sigma 18, alpha multiplied by 0.24. This matches the shadow Icon Composer 26 produced.

Save the results to:

- `dev/app-icon.icon` -> `dev/blueprint-macos-1024.png`
- `nightly/app-icon.icon` -> `nightly/nightly-macos-1024.png`
- `prod/app-icon.icon` -> `prod/black-macos-1024.png`

The result must be a 1024×1024 PNG with the classic macOS safe area: the opaque icon body is
824×824, inset 100 pixels on every side, with only the shadow extending into the surrounding
transparent canvas.

Do not edit the generated PNG or ICO files directly.

The desktop app also ships `nightly/Assets.car` or `prod/Assets.car`, which macOS 26 and newer use instead of the `.icns`. After changing an Icon Composer project, recompile its catalog with Xcode 26 or newer (shown for `nightly`):

```sh
xcrun actool assets/nightly/app-icon.icon --compile assets/nightly --app-icon app-icon \
  --output-partial-info-plist /dev/null --target-device mac --platform macosx \
  --minimum-deployment-target 26.0
rm assets/nightly/app-icon.icns
```

## Phone launch screen

`apps/mobile/assets/splash/welcome-{light,dark}.png` must equal frame 0 of the Welcome animation
(`motion()` in `packages/client-runtime/src/welcomeMotion.ts`), drawn at 1920×1140 over white or
black. After changing `welcome-motion/**/mark.png` or any other layer, rebuild both, or the logo
jumps when Welcome opens. The splash is native, so it reaches phones only with a new store build.

## Android launcher artwork

Android masks the central 72dp of a 108dp adaptive canvas, so the Icon Composer exports cannot be
used directly: their rounded-square silhouette gets framed again and the wordmark is cropped. The
Android artwork is instead rendered from the same Icon Composer SVG sources by
`vp run icons:export:android`:

- `apps/mobile/assets/android-icon-foreground.png` and `android-icon-mark.png`: the shared
  transparent wordmark, sized to stay inside the safe zone for both the adaptive foreground and
  Android's monochrome themed icon
- `apps/mobile/assets/android-icon-background-dev.png` and `-nightly.png`: full-bleed variant
  artwork (blueprint grid and annotations; night sky and clouds). Production uses a solid color.

Rerun the export after changing a layer SVG.
