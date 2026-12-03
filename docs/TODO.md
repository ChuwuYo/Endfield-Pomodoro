# 重构与修复清单

> 基于 2026-12 全仓静态审查与源码逐行核验整理，按实施依赖分为 5 个阶段，所有条目已去重并可独立勾选验收。优先级：`[P0]` 最高，`[P3]` 最低。

## 架构原则（局部微内核，拒绝过度设计）

1. **不做全项目 Event Bus / 插件框架**：`Pomodoro`、`TaskManager`、`SettingsPanel`、`PWAPrompt`、`Snackbar` 保持原生 React 单向数据流与 Context，不引入全局事件总线或 `emitAsync`。
2. **仅在真正痛点处做“纯逻辑核心 + 薄适配器”**：
   - **音频子系统**：抽离纯逻辑播放核心 `audioEngine`（意图 `playIntent` 与媒体元素事实分离 + 单调递增 `requestId` 并发令牌），`online` 与 `local` 降为薄数据源适配器。
   - **主题子系统**：收敛为按需懒加载的主题注册表，把未启用主题的 JS/CSS 与重资产踢出首屏和预缓存。
3. **高频状态与根树解耦**：仿照既有 `src/utils/appActivity.ts`，用轻量 `useSyncExternalStore` 承载每秒计时状态，彻底阻断 `App` 级联重渲染。
4. **单一事实来源与渐进落地**：消除 `vite.config.ts` 与 `src/` 的双份配置；按阶段推进，每步保持 `pnpm lint`、`pnpm exec biome check .`、`pnpm exec tsc -b --noEmit`、`pnpm build` 绿灯。

---

## Phase 1：音频引擎收敛与播放状态机重构

### 1.1 纯逻辑播放核心 `audioEngine`（消灭约 1,277 行双份重复代码与引擎层竞态）

- [x] [P1] 抽离共享 `audioEngine` 接管单一 `<audio>` 生命周期，用显式状态（`idle | loading | playing | paused | recovering | awaiting_network | error`）将用户意图（`playIntent`）与元素事实态分离，引入单调递增 `requestId` 并发令牌，并统一托管共享的 `volume` 与 `playMode`（`src/components/AudioPlayer.tsx:38, 173`、`src/hooks/useOnlinePlayer.ts`、`src/hooks/useLocalPlayer.ts`）—— 根治在线与本地切换时音量跳变和模式不同步。
- [x] [P1] 容错恢复期间豁免 `NotSupportedError`，不再误清空 `playIntent`（`src/hooks/useOnlinePlayer.ts:456-480`）—— 修复坏链触发 404 时打断 `onTrackFix` 续播与自动跳歌的问题。
- [x] [P1] 处理单曲歌单在 `RANDOM`（默认）与 `SEQUENCE` 模式下的播完收尾（`src/hooks/useOnlinePlayer.ts:159-173`、`src/hooks/useLocalPlayer.ts:101-108`）—— `nextIndex === currentIndex` 时显式归零重播或切回暂停，避免永久卡死在 `isPlaying = true`。
- [x] [P1] 切歌、清空歌单与 `LOOP` 重播时统一归零 `currentTime`、`duration` 与 `lastTimeRef`，并在列表为空时清理 `audio.src`（`src/hooks/useOnlinePlayer.ts:250-256, 634-643`、`src/hooks/useLocalPlayer.ts:453-461, 523-531`）—— 防止 `onTrackFix` 用上一首进度续播或清空后进度条溢出。
- [x] [P2] 用 `loadedUrlRef` 记录已加载原始 URL，并将 `isPlaying` 移出切歌加载 effect 依赖（`src/hooks/useOnlinePlayer.ts:445, 499`）—— 修复浏览器 URL 归一化导致暂停/恢复重头加载。
- [x] [P2] 合并冲突的双播放同步 `useEffect`，加载超时（15s）与暂停态 `loadedmetadata` 同步清除 `isLoading`，并补齐 `currentIndex` 依赖（`src/hooks/useOnlinePlayer.ts:195-206, 501-544`、`src/hooks/useLocalPlayer.ts:202-272`）—— 修复超时及 iOS Safari 暂停切歌卡死 `CONNECTING`。
- [x] [P2] 区分 `ended` 与 `error` 引发的切歌，确保 `LOOP` 模式遇到坏链能跳过或熔断停止（`src/hooks/useOnlinePlayer.ts:161-167, 293-319`）。
- [x] [P2] 统一封装安全 `play()`（全量 `.catch()` 处理 `AbortError` / `NotAllowedError`）并对非有限 `duration`/`seekTime` 做保护（`src/hooks/useOnlinePlayer.ts:165, 195, 639, 662-670`、`src/hooks/useLocalPlayer.ts:95, 132, 457, 473-482`）。
- [x] [P2] 同步计算初始随机索引、暂停空闲态禁止后台失败切歌风暴，且仅在 `enabled && isPlaying && playMode !== LOOP` 时预加载下一首（`src/hooks/useOnlinePlayer.ts:127-140, 386-419`）。

### 1.2 薄在线数据源适配器（`online`）与网络加固

- [x] [P1] 切歌或暂停时立即 `abort()` 在途 `onTrackFix` 请求，回调返回先校验 `requestId` 并读取最新 `isPlayingRef.current`（`src/hooks/useOnlinePlayer.ts:224-278`、`src/components/MusicPlayer.tsx:104-139`）—— 防止过期异步回调劫持当前曲目或把正常曲目切走。
- [x] [P1] 处理空 `url` 曲目（VIP / 无版权）：先暂停并清理上一首音源，再触发 `onTrackFix` 或过滤无 `url` 且无 `id` 的条目（`src/utils/musicApiAdapters.ts:87-103`、`src/hooks/useOnlinePlayer.ts:442-443`）—— 消除音画错位。
- [x] [P1] 封装 `fetchJsonWithTimeout` 保持超时与 `AbortSignal` 直至 `response.json()` 完成（`src/utils/fetchWithTimeout.ts:42-55`、`src/hooks/useMusicData.ts:85-98, 168-180`）—— 防止响应头返回后响应体卡死导致线路切换失效。
- [x] [P1] 严格校验 Meting 返回的音频/封面 URL：仅允许 `https:` 并拒绝 `localhost` 与 IPv4/IPv6 内网地址（`src/utils/musicApiAdapters.ts:56-73`）。
- [x] [P2] 切歌或 `canplay` 时清空 `awaitingNetworkUrl`；歌单或线路切换时重置 `trackRetryRef`，且在降级切线路期间保留播放意图以便自动续播（`src/hooks/useOnlinePlayer.ts:197-206, 232-242, 289, 379-384, 601-629`、`src/components/MusicPlayer.tsx:144`）。
- [x] [P3] 消费或清理 `useOnlinePlayer` 未接入 UI 的 `error` 状态与无用 `autoPlay` 参数；`useMusicData` 空 `id` 时清空旧列表；补齐 `asyncPool.ts:18` 拒绝态兜底（`src/hooks/useOnlinePlayer.ts:27, 83, 698`、`src/hooks/useMusicData.ts:60-63`、`src/utils/asyncPool.ts:18`）。

### 1.3 薄本地数据源适配器（`local`）与本地歌单交互

- [x] [P1] 修复 `removeTrack` 与异步元数据解析竞态：使用函数式状态更新、唯一实例 ID（而非文件指纹）、`mountedRef` 卸载守卫，并在替换或淘汰音轨时回收旧封面 `blob:` URL（`src/hooks/useLocalPlayer.ts:281-398, 492-541`）。
- [x] [P1] 本地封面改为仅对当前播放曲目按需提取，并对 `picture.format` 做图片 MIME 白名单校验（`image/jpeg`、`image/png`、`image/webp`、`image/gif`、`image/avif`），同时补齐本地 `onError` 错误提示或跳歌（`src/hooks/useLocalPlayer.ts:143-146, 345-351, 377-397`）。
- [x] [P1] `handleFileChange` 末尾重置 `e.target.value = ""`（`src/components/AudioPlayer.tsx:132-136`）—— 修复删除或清空后无法重新添加同一文件。
- [x] [P1] 切离本地模式（含网络恢复通知栏点击「切回在线」）时自动关闭本地弹窗，且 `useModalA11y` 传入 `showPlaylist && audioSource === "local"`（`src/components/AudioPlayer.tsx:98-115`）—— 防止页面滚动与键盘焦点被永久锁死。

### 1.4 播放器控件、音效与媒体会话收尾

- [x] [P2] 改造 `PlayerInterface` 封面与滑条交互：封面从不安全拼接的 `backgroundImage: url(...)` 改为 `<img referrerPolicy="no-referrer">` 并在 `onError` 时清空残留封面；将拖拽完成回调移出 `setState` updater；`onPointerCancel` 改为取消拖拽并补 `onLostPointerCapture`；拖拽期间缓存 `rect`；进度条从 `width` 改为合成层 `transform: scaleX()`（`src/components/PlayerInterface.tsx:87-98, 121-159, 261, 301-351, 485-495`）。
- [x] [P2] 将无 JSX 的 `src/components/SoundManager.tsx` 迁至 `src/hooks/useSound.ts`，兼容 iOS Safari `"interrupted"` 状态（`state !== "running"` 即尝试 `resume()`），并修复 `0 < vol < 0.01` 时增益反向拉升（`src/components/SoundManager.tsx:43-60, 92-118`）。
- [x] [P3] `mediaSession.ts:132` 统一转为绝对 URL 后再做去重比较，修复兜底封面重复写入。

---

## Phase 2：番茄钟状态机、高频 Store 与 PWA 生命周期

### 2.1 高频计时 Store 与 `App` 根树解耦

- [x] [P0] 仿照 `src/utils/appActivity.ts` 抽离轻量计时外部存储（`useSyncExternalStore`），仅由 `FooterStats` 与后台 `document.title` 叶子组件订阅，彻底消除每秒触发的 `App`、`HeaderBar`、`Dashboard`、`SettingsPanel`、`SnackbarProvider` 级联重渲染与 `Pomodoro` 二次渲染（`src/App.tsx:112-180, 280-321`、`src/hooks/useSessionStats.ts`）。
- [x] [P0] `Pomodoro` 计时 `useEffect` 移出 `timeLeft` 依赖（单 run 单定时器，不再每秒销毁重建 `setInterval`），并仅在状态切换与 `pagehide` 写 `sessionStorage`（`src/components/Pomodoro.tsx:179-199, 223-256`）。
- [x] [P0] `main` 的 `paddingBottom` 改用纯 CSS `calc(var(--footer-h, 0px) + ...)` 计算，消除每次渲染同步调用 `getComputedStyle()`；将 `useTranslation` 重命名或按语言缓存为稳定映射（`Record<Language, Translator>`）（`src/App.tsx:130, 284-288`、`src/utils/i18n.ts:759-763`）。

### 2.2 番茄钟状态机与统计精度

- [x] [P1] `onSessionsUpdate(nextCount, completedSeconds)` 显式传入本轮完成秒数，移除 `onTick` 的 `queueMicrotask` 竞态（`src/components/Pomodoro.tsx:138-168, 244-248`、`src/hooks/useSessionStats.ts:73-103`）—— 修复每次完成少记 1 秒，以及休眠/后台节流时丢失整段专注时长。
- [x] [P1] 按模式独立检测时长变更，运行中修改其他模式（如短休/长休）或当前模式时长时不强制中止并清零当前进度（`src/components/Pomodoro.tsx:201-221`）。
- [x] [P1] 刷新或标签页冻结期间已到期的计时器在 `parseStoredTimerPayload` 中返回 `expired` 标志并在挂载时结算完成；同时 `toggleTimer` 拦截 `timeLeft <= 0`（`src/utils/pomodoroState.ts:68-76`、`src/components/Pomodoro.tsx:224-228, 258-263`）—— 消灭 `00:00` 僵尸运行态。
- [x] [P2] 专注中点击「重置统计」记录本轮基线偏移，防止 1 秒后被 `totalWorkSeconds - timeLeft` 反弹覆盖（`src/hooks/useSessionStats.ts:73-99`）。
- [x] [P2] 补齐计时边界细节：跳过模式清除 `endAtRef`；钳制时钟回拨（`elapsed >= 0`）与非有限/`Infinity` 统计读值；自动续接时不再同毫秒叠加播放 `end` 与 `start` 提示音（`src/components/Pomodoro.tsx:104-168`、`src/utils/pomodoroState.ts:70-74`、`src/hooks/useSessionStats.ts:25-41`）。

### 2.3 PWA 静默更新、离线可用与容错

- [x] [P1] 修复 `isPageCurrentFor`：复用共享字体匹配规则排除按需加载的 CJK CSS，并在 `onNeedRefresh` 中用 `navigator.serviceWorker.getRegistration()` 兜底读取已存在的 `waiting` SW（`src/utils/pwaUpdate.ts:7-24`、`src/components/PWAPrompt.tsx:43-60`）—— 解决 4 种 CJK 语言静默激活恒失败与微任务竞态。
- [x] [P1] `PWAPrompt` 在静默激活生效后复位 `activationRequestedRef.current = false`（`src/components/PWAPrompt.tsx:31, 43-55, 164-172`）—— 修复长驻标签页此后永久忽略自动更新与跨标签刷新提示。
- [x] [P1] 首次 SW 受控时同步预热 `"/"`，并去掉 `document-pages` 运行时缓存的 7 天 `maxAgeSeconds`（`vite.config.ts:211-254`、`src/utils/pwaRegistration.ts:103-126`）—— 确保首次安装后及长离线场景可正常离线启动。
- [x] [P1] 为懒加载 `SettingsPanel` 包裹局部 `ErrorBoundary`（提供「重试」与「返回主页」）及非空 `<Suspense>` fallback（`src/App.tsx:40, 291-308`）—— 防止切设置加载失败崩毁整页、杀死计时与播放。
- [x] [P3] `checkForPwaUpdate` 离线时优先检查已有 `waiting` SW 再返回 `"offline"`（`src/utils/pwaRegistration.ts:60-61`）。

### 2.4 任务与设置持久化加固

- [x] [P2] `TaskManager` 补齐跨标签页 `storage` 同步、写入失败警告提示、输入法组字（`e.nativeEvent.isComposing`）忽略 `Enter`、输入 `maxLength` 限制与截断文本 `title` 提示，并使用函数式 `setTasks`（`src/components/TaskManager.tsx:16-112, 154`）。
- [x] [P2] `SettingsPersistence` 跳过首次挂载与 `storage` 跨标签同步时的回写；时长输入加上限并允许退格清空；`SettingsPanel` 全量改用函数式 `onSettingsChange((prev) => ...)`（`src/App.tsx:42-77, 216-232`、`src/utils/settings.ts:5-29`、`src/components/SettingsPanel.tsx:50-266`）。
- [x] [P3] 浏览器通知权限非 `"granted"` 时同步将 `notificationsEnabled` 置为 `false`（`src/utils/settings.ts:126-131`）。

---

## Phase 3：性能攻坚（编译器恢复、主题懒加载与体积瘦身）

### 3.1 恢复 React Compiler 热路径编译

- [ ] [P0] 消除 13 个核心组件/Hook 的 React Compiler 静默 bailout（`Pomodoro`、`MusicPlayer`、`AudioPlayer`、`PlayerInterface`、`Panel`、`Button`、`TerminalUI`、`Checkbox`、`CustomSelect`、`useSessionStats`、`useOnlinePlayer`、`useLocalPlayer`、`useMusicData`）：移除 2 处 `eslint-disable`、将 `try/catch` 存储读取与动态 `import("music-metadata")` 抽为模块顶层函数、解决 Babel 8 箭头参数解构默认值兼容问题，并在 lint/CI 中开启 bailout 诊断。

### 3.2 主题注册表懒加载与 `TacticalGrid` 预生成

- [ ] [P1] 将 8 套主题收敛为按需懒加载注册表（`React.lazy`），停止在首屏同步打包并执行未启用主题的 JS/CSS 与初始化逻辑（`src/components/TerminalUI.tsx:4-17`、`src/App.tsx:17`、`src/components/themes/index.ts`）。
- [ ] [P1] `TacticalGrid` 改为构建期预生成静态等高线 SVG，并将 112 条路径合并为 2 条 `<path>`，去掉全屏 CSS `drop-shadow`（`src/components/themes/tactical/TacticalGrid.tsx:233-284`、`src/components/themes/tactical/tactical.css:15-25`）—— 消除每次切换约 62 ms（4x 限速约 250 ms）的主线程阻塞。

### 3.3 隐藏 DOM、预缓存（1.74 MB）与空闲 GPU 瘦身

- [ ] [P1] 在线歌单 `[popover]` 关闭态仅保留空壳容器，展开后再渲染 `<li>` 列表（`src/components/MusicPlayer.tsx:410-489`）—— 消除约 600 个无用首屏节点与播放时 4 次/秒的隐藏列表重渲染。
- [ ] [P1] 瘦身 1.74 MB Workbox 预缓存与首屏资产：压缩 `MIKU1.webp`（306 KB 压至约 20 KB，补 `width`/`height`/`decoding="async"`）与 3 张 PWA PNG 图标（438 KB）；将 24 个 `music-metadata` 分块（291 KB）与非默认主题资源移出 precache 改运行时 `CacheFirst`；用 34 个内联 SVG（或构建期子集字体）替代 189 KB `remixicon.woff2`（`vite.config.ts:43-71, 211-230`、`src/components/themes/miku/MikuDecorations.tsx:2-19`）。
- [ ] [P1] 降低空闲 GPU 合成消耗：`IndustrialForeground` 隐藏态停用 `animate-ping-slow`；`NeonGrid` 的 `blur-[70px]` 与 `blur-[100px]` 改零开销 `radial-gradient`；去除 `PlayerInterface` 与 `AudioPlayer` 弹窗的嵌套 `backdrop-blur`；`document.hidden` 时暂停背景 CSS 动画与 `HeaderClock` 定时器（`src/components/themes/industrial/IndustrialForeground.tsx:27-39`、`src/components/themes/neon/NeonGrid.tsx:7, 45`、`src/components/AudioPlayer.tsx:217, 229`、`src/components/HeaderBar.tsx:33-37`）。
- [ ] [P2] 歌单 `scroll` 捕获监听忽略弹窗内部自身滚动并做 rAF 节流（`passive: true`）；`useFooterHeight` 改读 `entries[0].borderBoxSize` 避免读 `offsetHeight`（`src/components/MusicPlayer.tsx:322-331`、`src/hooks/useFooterHeight.ts:13-22`）。
- [ ] [P3] 裁剪 `src/index.css:3-7` 绕过插件残留的 5 个 `.woff` 字体（84 KB）；`lcpPreloadPlugin` 改为 `injectTo: "head-prepend"`；移除 `OriginForeground` 与 `Pomodoro` 上的常驻 `will-change: transform`（`vite.config.ts:72-83, 97-156`、`src/components/themes/origin/OriginForeground.tsx:29-36`、`src/components/Pomodoro.tsx:409`）。

### 3.4 性能基准脚本 `scripts/bench.mjs` 修复

- [ ] [P2] 修复 `bench.mjs` 采集失真：在 `markStart` 清零 `mutations`/`longTasks`/`frames` 并在 `markEnd` 停止记录；通过 CDP 拦截外网 Meting API 使用固定歌单夹具；对 `precacheKB`/`domNodes` 等确定性指标收紧容差；`--save` 改棘轮取小；补充重主题与播放态场景（`scripts/bench.mjs:166-189, 375, 505-601`）。

---

## Phase 4：视觉对比度、动效、无障碍、触控与安全

### 4.1 主题对比度与颜色令牌（暂缓：涉及配色调整的条目先不做，后续边看界面边决定是否改色）

- [ ] [暂缓][P0] 新增 `--color-on-primary`（及浅色主题 ink 令牌），校准 `INDUSTRIAL`（默认）、`MIKU`、`AZURE` 与 `TACTICAL` 错误色，使全部主按钮、标签与状态文字达到 WCAG 1.4.3 AA（>= 4.5:1）（`src/config/themes.ts:80-123`、`src/components/ui/Button.tsx:14`、`src/components/ThemeSelector/index.tsx:95`）。
- [ ] [P1] 修复 3 处对 Hex 变量无效的 `rgba(var(--color-primary), ...)` 发光阴影，统一改用 `color-mix(in srgb, var(--color-primary) <pct>%, transparent)`（`src/components/ui/Button.tsx:14`、`src/components/Pomodoro.tsx:339`、`src/components/PlayerInterface.tsx:346`）。
- [ ] [P1] 为 `.playlist-dropdown` 补充 `color-mix(in srgb, var(--color-surface) 92%, transparent)` 底色，解决全透明导致的文字重影（`src/index.css:430-445`）。
- [ ] [暂缓][P1] 清理泄漏到浅色主题的硬编码 `bg-black/*`、`text-black` 与 `red-*`，全部改用语义颜色和阴影令牌（`Button.tsx`、`TaskManager.tsx`、`HeaderBar.tsx`、`AudioPlayer.tsx`、`MusicPlayer.tsx`、`PlayerInterface.tsx`、`Panel.tsx`、`CustomSelect.tsx`）。
- [ ] [P2] 同步 `src/index.css:56-65` 的 `:root` 回退色与 `THEMES.INDUSTRIAL`；将 `miku.css:13` 的 `.animate-equalizer` 限定到 `html[data-theme="MIKU"]` 下；补齐 `AZURE`/`INDUSTRIAL` 面板标题按钮的 `:focus-visible` 对比色。

### 4.2 动效规范与减弱动态偏好

- [ ] [P1] 在 `src/index.css`、`neon.css`、`matrix.css`、`miku.css`、指针跟随层与 `scrollIntoView` 中补齐 `prefers-reduced-motion: reduce`（保留温和淡入淡出，停止无限循环与位移动画）。
- [ ] [P1] 替换 9 个文件中 17 处 `transition: all` / `transition-all` 为显式属性列表，并将 `.text-hover-fill::before` 的 `width` 动画改为 `clip-path: inset()`（`src/index.css:400-410`）。
- [ ] [P2] 手写 `:hover` 位移包进 `@media (hover: hover) and (pointer: fine)` 防触屏粘滞；`abyssal.css`/`azure.css` 覆写按钮 `transition` 时保留 `scale` 过渡；`viewTransition.ts` 在 `transition.ready` 阶段恢复过渡；`placeAnchoredPopover` 矮视口选择空间更大一侧并写入 `transform-origin`（`src/utils/placeAnchoredPopover.ts:36, 70-98`、`src/utils/viewTransition.ts:16-51`）。
- [ ] [P3] 沉淀统一动效 token，为在线歌单 popover、`CustomSelect` 下拉、`SnackbarItem` 可中断进出、本地歌单弹窗补强微动效，并移除静止/暂停态多余的 `animate-pulse`。

### 4.3 无障碍（A11y）、触控响应式与 i18n

- [ ] [P1] 静音控件由 `<i role="button">` 改为原生 `<button type="button">`；为 `Checkbox` 补齐 `focus-within`/`has-[:focus-visible]` 轮廓，为桌面端任务/曲目删除按钮补 `md:focus-visible:opacity-100`；为背景装饰层加 `aria-hidden="true"` 且 Miku 装饰图设 `alt=""`（`src/components/PlayerInterface.tsx:457-474`、`src/components/Checkbox.tsx:17-30`、`src/components/TaskManager.tsx:161`、`src/components/AudioPlayer.tsx:340`、`src/components/TerminalUI.tsx:43`、`src/components/themes/miku/MikuDecorations.tsx:14-35`）。
- [ ] [P1] 根字号改为百分比缩放（尊重浏览器字体偏好），移动端 `<Input>` 不小于 `16px` 防 iOS 自动放大；补齐小于 `24×24px` 的触控热区；为 `HeaderBar`、`<main>`、`SnackbarProvider` 补 `env(safe-area-inset-*)`，本地歌单弹窗改为 `max-h-[80dvh]`（`src/index.css:53-95`、`src/components/HeaderBar.tsx:59`、`src/components/snackbar/SnackbarProvider.tsx:144`、`src/components/AudioPlayer.tsx:229`）。
- [ ] [P2] 补齐交互与语义细节：`CustomSelect` 外部关闭监听改 `pointerdown`；修正 `h1` 跳 `h3` 层级并加 `<nav>`/`aria-current`；修正「清除已完成」的 `aria-label` 与可见文案一致；弹窗打开时 `#root` 设 `inert`；`SnackbarProvider` 预挂持久 `aria-live` 容器；装饰图标补 `aria-hidden="true"`、`Input` 步进按钮防落焦进 `aria-hidden`；对齐 `useIsMobile` 与 768px 断点。
- [ ] [P2] 补齐 i18n 缺口：本地化硬编码的 `ONLINE`/`OFFLINE`、`Unknown Track`/`Unknown Artist`；`HeaderClock` 日期使用当前应用语言；英文短/长休文案补 `(MIN)` 消除误读；`detectBrowserLanguage` 遇到显式 `en` 时直接返回英文（`src/components/HeaderBar.tsx:44-46, 105`、`src/utils/musicApiAdapters.ts:95-97`、`src/utils/i18n.ts:11-12`、`src/utils/languageLocale.ts:40-44`）。

### 4.4 HTTP 安全响应头

- [ ] [P1] 在 `vercel.json` 增加全局安全响应头：`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`、`Permissions-Policy`、`Strict-Transport-Security` 以及适配构建期引导脚本的 `Content-Security-Policy`（`vercel.json:1-15`）。

---

## Phase 5：单一事实来源、类型收紧与死代码清理

- [ ] [P1] 消除构建与运行时双份配置：`vite.config.ts` 直接复用 `src/` 的 `MUSIC_API_URLS`、`STORAGE_KEYS` 与按需字体匹配辅助函数，且 `optimizeFontAndIconCss` 仅在 `apply: "build"` 阶段裁剪图标（`vite.config.ts:43-51, 145, 256-276`）。
- [ ] [P1] `CustomSelect<T extends string>` 泛型化并收紧 `handleMusicConfigChange` / `UseMusicDataProps` 字面量联合类型；在 `tsconfig.app.json` 启用 `noUncheckedIndexedAccess`（`src/components/CustomSelect.tsx:3-17`、`src/App.tsx:132-140`、`tsconfig.app.json:19-26`）。
- [ ] [P2] 将 `MusicTrack` 与 `Song` 合并进 `src/types.ts`（消除 `utils/` 反向依赖 `hooks/`）；将 `useMusicData` 返回态、`TimerPayload`、`AnchoredPopoverPlacement` 改为可辨识联合类型。
- [ ] [P2] 删除死资源与死代码：`src/assets/images/Pomodoro.webp`、`STORAGE_KEYS.CURRENT_SESSION_START`、`MINUTES_PER_HOUR`、`SOUND_TICK_DURATION` 及 `"tick"` 分支、4 个未使用的 i18n 键（`SYSTEM_TIME`、`ONLINE_STREAM`、`TASKS_CLEARED`、`pwa_offline`）。
- [ ] [P2] CI 改用只读 `biome ci .` 替代 `--write` + `git status`，并评估在 ESLint 启用 `@typescript-eslint/no-floating-promises`（`.github/workflows/ci.yml:41-45`、`eslint.config.js`）。
