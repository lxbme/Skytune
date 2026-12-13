# Sky-Tune Studio

基于 **Tauri v2 (Rust) + React 19 + TypeScript + Tailwind CSS v4 + Zustand** 构建的《光·遇》（Sky: Children of the Light）桌面端琴谱演奏、编谱与 PC 窗口自动弹奏工作台。

## 核心特性

- **双工作区分离设计**
  - **演奏（Perform）**：60fps 下落式瀑布流、3×5 光遇交互琴键盘、12 大调实时移调、0.25x–2.0x 变速、A-B 区间循环、原曲音频 A/B 对照与同步偏移微调。
  - **编辑（Edit）**：专业暗色横向钢琴卷帘编辑器（选择 / 绘制 / 擦除、节拍网格吸附、量化、去重、移调、多选批量编辑、60 步 Undo/Redo、JSON & Sky Studio UTF-16LE `.txt` 导出）。
- **可导入演奏主题包（Theme Pack）**
  - 默认内置克制专业的 `Studio Dark` 暗色工作室主题。
  - 支持通过顶栏「主题包」面板或直接拖拽导入 `.skytune-theme.json` 自定义主题包（支持自定义配色、窗口标题栏风格、瀑布流与键盘视觉、舞台装饰、按钮徽章与透明立绘，自动持久化到本地应用数据目录）。
  - 主题包仅作用于「演奏」工作区，切换至「编辑」工作区时自动保持克制专业的暗色编辑界面。
- **Windows 原生体验与 PC 自动弹奏**
  - 隐藏原生 Windows 标题栏，内置主题化自定义标题栏（拖拽、双击最大化/还原、窗口置顶、最小化/最大化/关闭）。
  - Win32 窗口句柄枚举、UIPI 权限状态检测、前台 SendInput / 后台 PostMessage 自动弹奏与全局快捷键（`F8` 急停 / `F9` 暂停继续）。

## 主题包导入格式（`.skytune-theme.json`）

```json
{
  "format": "skytune-theme-pack",
  "schemaVersion": 1,
  "id": "my-custom-theme",
  "name": "My Custom Theme",
  "subtitle": "自定义主题",
  "colorScheme": "light",
  "cssVars": {
    "--st-bg-base": "#FFF6F9",
    "--st-accent-l1": "#F06292"
  },
  "titlebar": {
    "bg": "#FFE3EE",
    "brandStyle": "ribbon",
    "accentTag": "Custom"
  },
  "decorations": {
    "variant": "pastel-ribbon",
    "topBarAccent": true,
    "stageCornerOrnaments": true,
    "stageTag": "Concert Stage"
  },
  "buttonLogos": {
    "brandLogo": "ribbon-ears",
    "playButtonStyle": "ear-crown",
    "autoPlayCtaIcon": "mini-bow",
    "keyGlyphStyle": "kawaii-glyphs",
    "activeTrackBadge": "mini-bow"
  },
  "tachie": {
    "imageUrl": "data:image/png;base64,...",
    "chibiUrl": "data:image/png;base64,...",
    "name": "Companion",
    "defaultOpacity": 0.92,
    "reactiveBounce": true
  }
}
```

## 本地开发与构建

环境要求：[Bun](https://bun.sh/) + [Rust (stable)](https://rustup.rs/) + Windows WebView2 Runtime。

```powershell
bun install

# 启动 Tauri 桌面端开发模式
bun run tauri dev

# 仅启动前端预览
bun run dev

# 运行测试与生产构建
bun test
bun run build
cargo test --manifest-path src-tauri/Cargo.toml

# 打包 Windows Release 安装包与可执行文件
bun run tauri build
```

## 发布 Release

推送语义化版本标签（例如 `v0.1.0`）即可触发 GitHub Actions [release.yml](.github/workflows/release.yml)，自动执行前后端测试并构建发布 NSIS 安装包、MSI 安装包、绿色便携版 `.exe` 及 `SHA256SUMS.txt`：

```bash
git tag v0.1.0
git push origin v0.1.0
```
