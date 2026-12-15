# Endfield Pomodoro

> **TERMINAL_Version // SYSTEM_ONLINE**
>
> 一个受 Cyber UI 和终末地风格启发的沉浸式 Web 番茄钟应用。

[English](./README.md) | [简体中文](./README.zh-CN.md)

## 核心特性

- **番茄钟**：呼吸灯效环形进度条，支持工作 / 短休 / 长休自动循环；配置长期持久化，专注统计仅在当前标签页会话生效。
- **音频控制终端**：支持本地音频导入与基于 MetingAPI 的在线歌单（网易云 / QQ 音乐等），提供封面展示、后台播放与系统媒体控件。
- **任务与主题**：任务列表上限 6 条以保持聚焦；支持自定义计时与音效、基于 CSS 变量的动态主题特效，以及中/英/日/韩 5 种界面语言。
- **PWA 支持**：基于 Workbox 的离线缓存、PWA 环境下在线音乐 API 过滤，以及提示式更新（空闲时自动应用，忙碌时仅提示）。

## 技术栈

- **核心框架**：React 19 + React Compiler、TypeScript 7、Vite 8、TailwindCSS v4
- **资源与 PWA**：自托管 `@fontsource/*`（JetBrains Mono / Rajdhani / Noto CJK）、内联 SVG 图标、`vite-plugin-pwa`
- **测试与质量**：Vitest + Testing Library、ESLint、Biome

## 快速开始

需要 **Node.js >= 22.22.2**（CI 使用 Node.js 26 LTS）和 **pnpm**（推荐）。

```bash
git clone https://github.com/ChuwuYo/Endfield-Pomodoro.git
cd Endfield-Pomodoro
pnpm install
pnpm dev
```

打开终端显示的本地地址（默认 `http://localhost:5173`）。

## 脚本命令

| 命令 | 说明 |
| :--- | :--- |
| `pnpm dev` | 启动开发服务器 |
| `pnpm build` | 类型检查并构建生产版本 |
| `pnpm preview` | 本地预览生产构建 |
| `pnpm lint` | 运行 ESLint 检查 |
| `pnpm format` | 使用 Biome 格式化代码 |
| `pnpm check` | 运行 Biome 综合检查 |
| `pnpm test` | 运行 Vitest 测试（`pnpm test:watch` 为监听模式） |
| `pnpm bench` | 本地性能基线检查（需先执行 `pnpm build`；`pnpm bench:save` 更新基线） |

## 自定义配置

- **新增主题**：在 `src/config/themes.ts` 添加颜色变量，可选在 `src/components/themes/<preset>/` 添加视觉特效并从 `src/components/themes/index.ts` 导出。
- **新增语言**：在 `src/utils/i18n.ts` 添加翻译，在 `src/types.ts` 注册 `Language`，并在 `src/utils/cjkFont.ts` 配置对应字体。
- **默认音乐**：在 `src/config/musicConfig.ts` 修改默认歌单与初始音量。

## 贡献

欢迎提交 Issue 或 Pull Request，请遵循 [`AGENTS.md`](./AGENTS.md) 中的开发规范并确保通过 `pnpm lint` 与 `pnpm check`。

## 许可证

[MIT](LICENSE) © 2025 ChuwuYo

## 鸣谢

- [MetingJS](https://github.com/metowolf/MetingJS)
- 在线 Meting API 源：`api.injahow.cn`、`meting.furwolf.com`、`meting.api.418121.xyz`、`meting.jinghuashang.cn`
