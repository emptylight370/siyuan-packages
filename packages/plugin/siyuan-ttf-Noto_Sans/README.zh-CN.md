# 思源笔记 NotoSans 插件

字体文件来自：[Noto - Google Fonts](https://fonts.google.com/noto)，使用 [rudymohammadbali/FontConverter](https://github.com/rudymohammadbali/FontConverter) 由 .ttf 格式转换为 .woff 格式

## 注意

- 本插件可能与集市中的其他字体或 Emoji 插件不兼容，使用本插件时请禁用其他字体或 Emoji 插件。
- 本插件优先尝试使用系统自带 NotoSans 字体，如无法加载字体则回退至插件附带字体文件。系统字体仅在 Windows 系统下经过测试可用。
- 本插件附带的字体文件为可变字体，对系统版本有一定要求，大致范围见下：
  - 电脑: Windows 10 (1607+) 或 macOS 10.13+
  - 手机: iOS 11+ 或 Android 8.0+
  - 浏览器: Chrome 62+, Firefox 62+, Safari 11+, Edge (Chromium)
- 如果系统不满足上述要求，建议自行在系统中安装字体，以防止可变字体不可用。

> [!NOTE]
> 本插件修改字体范围：全局。修改变量：`--b3-font-family-default`。
> 与设置中编辑器字体兼容，与修改其余变量插件/代码片段兼容。
> 在设置中修改全局字体会覆盖插件效果，目前插件作为默认全局字体启用。

> [!TIP]
> 修复发布服务时，因为使用了新版本声明语法，旧版本不受支持。如果你所用的版本无法更新，又遇到了发布服务下无法加载字体的问题，请参考 `plugin.json` 中的 `publish` 字段修改，注意将 `"fonts"` 文件夹替换为文件夹下的文件，注意每个字体文件均需列出。

## [更新日志](https://github.com/emptylight370/siyuan-ttf-Noto_Sans/blob/main/changelog.md)

- 2026-10-31 支持在独立设置窗口中加载字体(3.8.7)
- 2026-09-24 修复发布服务加载失败问题
- 2026-09-10 适配思源 3.8.2、3.8.3 版本
- 2026-06-30 适配思源 3.7.0 版本
- 2026-02-23 更新赞助链接

## 鸣谢

模板仓库：[TCOTC/siyuan-ttf-HarmonyOS_Sans_SC-and-Twemoji](https://github.com/TCOTC/siyuan-ttf-HarmonyOS_Sans_SC-and-Twemoji)

支持开发：[链接](https://blog.emptylight.cn/sponsor)

## 许可

插件代码以 [Mozilla 公共许可证 2.0](LICENSE) 发布。随包分发的字体文件（Noto Sans / SC / TC / JP，`fonts/`）**不受 MPL-2.0 许可约束**——© The Noto Project Authors，以 [SIL 开源字体许可 1.1](https://openfontlicense.org/) 授权，许可全文随包附带于 `fonts/OFL_*.txt`（包许可表达式：`(MPL-2.0 AND OFL-1.1)`）。
