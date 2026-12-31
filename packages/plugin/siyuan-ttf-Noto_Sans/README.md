# SiYuan NotoSans Plugin

The font files comes from: [Noto - Google Fonts](https://fonts.google.com/noto), converted from .ttf format to .woff format using [rudymohammadbali/FontConverter](https://github.com/rudymohammadbali/FontConverter).

## Notice

- This plugin may not be compatible with other fonts or Emoji plugins in the bazaar, please disable other fonts or Emoji plugins when using this plugin.
- This plugin first tries to use the system's own NotoSans font, then fallback to the font files in the plugin if can't load font. System font only tested available in Windows system.
- The font files included in this plugin is Variable Font, have some requires on system version, see the general scope below:
  - Computer: Windows 10 (1607+) or macOS 10.13+
  - Mobile Phone: iOS 11+ or Android 8.0+
  - Browser: Chrome 62+, Firefox 62+, Safari 11+, Edge (Chromium)
- If your system doesn't match the requirements above, it is recommended to install the fonts yourself within the system to prevent the use of variable fonts from becoming unavailable.

> [!NOTE]
> This plugin modifies the font range: global. Modifies the variable: `--b3-font-family-default`.
> Compatible with editor font in settings, compatible with other plugins/code snippets that edit other variables.
> Changing the global font in settings will override the plugin's effect. Currently the plugin is enabled as the default global font.

> [!TIP]
> When fixing the issue in publish mode, plugin use new declaration syntax, it's not support in old version. If your version can't upgrade plugin, and have the issue that can't load font in publish mode, please modify the `publish` field in `plugin.json`, referring to the latest `plugin.json`. Notice: you should replace the `"fonts"` directory with the files in it, list every font files.

## [ChangeLog](https://github.com/emptylight370/siyuan-ttf-Noto_Sans/blob/main/changelog.md)

- 2026-10-31 Support load fonts in independent settings window(3.8.7)
- 2026-09-24 Fix issue that publish service loaded error
- 2026-09-10 Adapt to SiYuan 3.8.2, 3.8.3
- 2026-06-30 Adapt to SiYuan 3.7.0
- 2026-02-23 Update sponsorship link

## Acknowledgments

Template repo: [TCOTC/siyuan-ttf-HarmonyOS_Sans_SC-and-Twemoji](https://github.com/TCOTC/siyuan-ttf-HarmonyOS_Sans_SC-and-Twemoji)

Support development: [Link](https://emptylight370.github.io/sponsor)

## License

The plugin code is licensed under the [Mozilla Public License 2.0](LICENSE).
The bundled font files (Noto Sans / SC / TC / JP, `fonts/`) are **not** covered
by the MPL-2.0 license — they are © The Noto Project Authors and licensed under
the [SIL Open Font License 1.1](https://openfontlicense.org/), full license
texts bundled in `fonts/OFL_*.txt` (package license:
`(MPL-2.0 AND OFL-1.1)`).
