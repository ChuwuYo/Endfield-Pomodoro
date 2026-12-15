# Endfield Pomodoro

> **TERMINAL_Version // SYSTEM_ONLINE**
>
> An immersive Pomodoro timer web app inspired by Cyber UI and Endfield aesthetics.

[English](./README.md) | [简体中文](./README.zh-CN.md)

## Features

- **Pomodoro Timer**: Breathing-glow circular progress ring, Work / Short Break / Long Break auto-cycles, persistent settings, and session-scoped focus stats.
- **Audio Terminal**: Dual-mode player supporting local browser audio files and online playlists via MetingAPI (NetEase, QQ Music, etc.), with cover art, background playback, and Media Session controls.
- **Tasks & Themes**: Focused task list (max 6 tasks), customizable timer/audio settings, CSS-variable-driven themes with per-theme visual effects, and 5 UI languages (`en`, `zh-CN`, `zh-TW`, `ja`, `ko`).
- **PWA**: Workbox offline caching, API-filtered online music playback in installed apps, and prompted updates (auto-applied when idle, prompted when busy).

## Tech Stack

- **Core**: React 19 + React Compiler, TypeScript 7, Vite 8, TailwindCSS v4
- **Assets & PWA**: Self-hosted `@fontsource/*` (JetBrains Mono / Rajdhani / Noto CJK), inline SVG icons, `vite-plugin-pwa`
- **Testing & Quality**: Vitest + Testing Library, ESLint, Biome

## Getting Started

Requires **Node.js >= 22.22.2** (CI uses Node.js 26 LTS) and **pnpm** (recommended).

```bash
git clone https://github.com/ChuwuYo/Endfield-Pomodoro.git
cd Endfield-Pomodoro
pnpm install
pnpm dev
```

Open the local URL printed in the terminal (default `http://localhost:5173`).

## Scripts

| Command | Description |
| :--- | :--- |
| `pnpm dev` | Start the dev server |
| `pnpm build` | Type-check and build for production |
| `pnpm preview` | Preview the production build locally |
| `pnpm lint` | Run ESLint |
| `pnpm format` | Format code with Biome |
| `pnpm check` | Run Biome checks |
| `pnpm test` | Run Vitest tests (`pnpm test:watch` for watch mode) |
| `pnpm bench` | Local perf check against `bench/baseline.json` (run `pnpm build` first; `pnpm bench:save` to update baseline) |

## Customization

- **Themes**: Define CSS variables in `src/config/themes.ts` and add optional effects under `src/components/themes/<preset>/` (exported via `src/components/themes/index.ts`).
- **Languages**: Add translations in `src/utils/i18n.ts`, register the locale in `src/types.ts`, and map its font in `src/utils/cjkFont.ts`.
- **Default Music**: Configure the default playlist and volume in `src/config/musicConfig.ts`.

## Contributing

Issues and pull requests are welcome. Follow the conventions in [`AGENTS.md`](./AGENTS.md) and ensure `pnpm lint` and `pnpm check` pass.

## License

[MIT](LICENSE) © 2025 ChuwuYo

## Acknowledgments

- [MetingJS](https://github.com/metowolf/MetingJS)
- Online Meting API sources: `api.injahow.cn`, `meting.furwolf.com`, `meting.api.418121.xyz`, `meting.jinghuashang.cn`
