# tmdcheck

**tmd** 是带待办扩展的 Markdown（`.tmd` / `.md` GitHub 风格任务列表、日程、`[ key:: value ]` 字段与 `{...}` CSS 修饰符）。  
**tmdcheck**（与 [`tmd` 命令行工具](crates/tmd-cli/README-zh_CN.md)一同安装）是一款基于 Tauri、GTK/WebKitGTK 与 CodeMirror 构建的轻量级桌面小组件与日常 Markdown 编辑器。

## 界面预览

### 预览模式与任务日程
![预览模式与任务日程](docs/screenshots/preview-schedules.png)

![日程日期与时间轴选择器](docs/screenshots/schedule-dialog.png)

### 分栏实时编辑、私有任务、指示器外观与调色板
![分栏实时编辑](docs/screenshots/split-editor.png)

![私有任务、日程任务与到期提醒](docs/screenshots/private-and-placement.png)

![指示器外观切换菜单](docs/screenshots/indicator-looks.png)

![直角色块调色板对话框](docs/screenshots/color-palette.png)

### 跨文件项目任务日程、时间轴 / 甘特图与智能筛选（`Ctrl+Shift+T`）
![项目任务日程聚合](docs/screenshots/project-agenda.png)

![项目时间轴 / 甘特图与已保存智能视图](docs/screenshots/timeline-gantt.png)

### 看板视图、文档模板、数学公式 / SVG 图表与知识图谱
![按状态、优先级或标签分组的看板视图](docs/screenshots/kanban-board.png)

![支持变量展开的文档与任务模板](docs/screenshots/templates-dialog.png)

![离线 LaTeX 数学公式、SVG 图表与扩展语法](docs/screenshots/features-math-diagrams.png)

![反向链接与本地知识图谱浏览](docs/screenshots/knowledge-graph.png)

### 打印效果演示（`demo/zh_CN/printing.tmd`）
![打印效果对比：ACLAS、XPrinter 热敏黑白与通用 PostScript 经典黑白 / 应用主题对比](docs/screenshots/printing-comparison.png)

### 外观、语音 / ASR、样式与字体偏好
![外观、指示器样式与日程位置](docs/screenshots/settings-appearance.png)

![语音与 ASR 设置](docs/screenshots/settings-voice.png)

![显示样式与字体偏好](docs/screenshots/settings-styles.png)

![打印样式设置](docs/screenshots/settings-print-styles.png)

![打印设置与打印机列表](docs/screenshots/settings-print.png)

![字体偏好对话框](docs/screenshots/font-preferences.png)

### 桌面任务面板（`tmdcheck --panel`）
![主编辑器旁的半透明桌面任务面板](docs/screenshots/desktop-panel.png)

*紧凑、可拖动的半透明桌面面板，显示与主编辑器相同的任务。*

### ChronoArchive（`.car`）、Parlang（`.par`）与格式转换
![ChronoArchive 语法高亮](docs/screenshots/chronoarchive-highlighting.png)

*编辑 ChronoArchive（`.car`）文档，时间戳、属性、标签和嵌入的代码均有语法高亮。*

![Parlang 语法高亮](docs/screenshots/parlang-highlighting.png)

*以语法高亮方式编辑缩进式 Parlang（`.par`）大纲。*

![在 TMD、ChronoArchive 和 Parlang 之间转换的另存为菜单](docs/screenshots/format-conversion.png)

*通过 **文件 → 另存为 (.tmd / .car / .par)** 转换文档格式。*

### 布局与键盘快捷键
![显示各种布局及其键盘快捷键的视图菜单](docs/screenshots/layouts-menu.png)

*通过 **视图 → 布局** 或键盘快捷键，在内置布局和自定义布局之间切换。*

![可设置局部和全局快捷键的管理布局对话框](docs/screenshots/manage-layouts.png)

*在 **管理布局** 中保存命名布局，并设置局部和全局快捷键。*

### 文件夹视图
![侧边栏文件夹视图列出文档及其标题](docs/screenshots/folder-view.png)

*浏览当前文件夹中的文档，侧边栏会显示每个文档的标题。*

### 默认搜索目录、趋势报告与命令行
![默认搜索目录首选项](docs/screenshots/search-directories.png)

*在 **首选项 → 常规** 中配置 `tmd` 默认搜索的目录。*

![包含折线图、柱状图和数据表格的任务趋势报告](docs/screenshots/trends-report.png)

*`tmd trends --gui` 生成的报告，包含图表和每日数据表格。*

![终端中的 tmd 命令行工具](docs/screenshots/tmd-cli.png)

*使用 `tmd` 命令行工具查看任务、统计进度、完成任务和转换格式。*

## 核心特性

### 视图与编辑
- **三种视图模式**（`Ctrl+1` / `Ctrl+2` / `Ctrl+3`）：**预览**、**分栏**（支持双向行列光标与滚动同步）和 **源码**。
- **命令与设计双模式**（`F5`）：
  - **命令**（默认）：类 Vim 命令模式，按键作为命令执行而非写入文档（`/` 查找、`Space` 切换完成、`d` 删除/按截止排序、`0`–`5` 优先级、`[` 未完成、`]` 关闭、`'` 私密、`>`/`Tab` 缩进、`<`/`Shift+Tab` 取消缩进、`$` 预估耗时、`p`/`n`/`t` 排序、`D`/`P`/`T`/`H`/`N`/`R` 分组与编号切换）。
  - **设计**：所见即所得行内编辑，支持光标、文字选中、表格单元格跳转（`Tab` / `Shift+Tab`）以及拖动手柄缩放图片与视频。
- **多标签工作区**：拖动重排标签、中键关闭、双击空白栏新建标签、`F2` 就地重命名文件，支持拖放 Markdown 文件到窗口打开。
- **文件树与面包屑导航**（`Ctrl+L`）：支持项目树（自动定位 `--project-dir`、版本库根或主目录）和常用位置，带文件类型图标及完整键盘导航（方向键、`Enter`/`Space`、`Home`/`End`、`Escape`、首字母跳转）。
- **自动保存与崩溃恢复**：后台定时自动保存、原子写入、外部修改检测与冲突提示、**文件 → 恢复**，以及位于 `~/.cache/tmdcheck/drafts` 的崩溃恢复草稿缓存。
- **源码视图 Git 集成**：实时 Git 差异边栏指示（相对 `HEAD` 的新增/修改/删除）与可切换的行内 Blame。

### 任务与 `.tmd` 扩展语法
- **任务状态与嵌套**：`[ ]` 未完成、`[x]`/`[X]` 已完成、`[-]` 已关闭、`[/]` 已取消，支持任意层级嵌套及跨缩进层级的三区拖拽重排（上方 / 子任务 / 下方）。
- **日程与循环任务**：
  - 任务末尾附加开始与截止字段（如 `[ started:: 09:00 ] [ due:: 17:30 ]`、`[ due:: 2026-12-30 17:30 ]`），提供可视化 0–23 小时时间轴选择器、12h/24h 切换与快捷预设。
  - 循环日程（`[ repeat:: every day 09:00 ]`、`[ repeat:: every mon,wed 09:00 ]`、`[ repeat:: every 15 10:00 ]`）。
  - 自动评估 10 种日程紧迫度状态（已逾期、即刻到期、紧急、即将到期、进行中、今日、明日、本周、未来、未排期），并提供桌面到期提醒与可点击应用内通知。
- **任务元数据与徽章**：
  - 优先级（`[ priority:: 1 ]` – `[ priority:: 5 ]`，点击循环切换）
  - 预估工时与实时计时器（`[ est:: 30m ]`、`[ spent:: 25m ]`）
  - 负责人与上下文标签，可直接写在任务文本中（`@work`、`#release`），也可使用字段（`[ assignee:: work ]`、`[ tags:: release, docs ]`）
- **CSS 修饰符**：`{.class}`、`{#id}` 和 `{key=val}` 用于控制显示样式，例如 `{.highlight} {color=#0a66c2}`。图片后也可紧接修饰符，例如 `![示意图](image.png){width=320 height=180}`。
- **私密与加密任务**：
  - `{.private}` 在关闭 **显示隐藏项**（`Ctrl+Alt+H`）时隐藏敏感任务；**显示已关闭项**（`Ctrl+Alt+C`）控制已关闭任务的显隐。
  - 基于密码的 AES-256-GCM 加密私密任务块（`{.private} [ enc:: ... ]`），支持会话解锁、永久解密与一键全部锁定。

### 效率、多维视图、媒体与语音
- **快速命令面板**（搜索菜单 / `Ctrl+K`）：模糊跳转项目文件、打开的标签页、`#标题`/`#锚点`、`@任务` 及 `>命令`。
- **跨文件项目任务日程与时间轴 / 甘特图**（`Ctrl+Shift+T`）：汇总整个项目树中的任务，支持智能筛选查询（`@me + overdue + !1..2`）、已保存虚拟视图、横向甘特时间轴、行内勾选与跳转定位。
- **看板视图（Kanban）**：按 **状态**、**优先级** 或 **`#标签`** 分列展示，支持拖拽卡片跨列同步修改源码。
- **文档与任务模板**：内置日报、会议纪要、迭代清单、周复盘与项目 RFC，支持 `.tmdcheck/templates/` 与 `~/.config/tmdcheck/templates/` 自定义模板及 `{{date}}`、`{{time}}`、`{{weekday}}`、`{{week}}`、`{{title}}` 变量展开。
- **双链、反向链接与知识图谱**：支持 `[[笔记|别名]]`、`[[笔记#章节]]` 跳转及工作区反向链接与交互式 SVG 知识图谱浏览。
- **离线公式与图表**：预览与打印 / PDF 导出均支持行内 / 块级 LaTeX 数学公式与离线 SVG Mermaid / 流程图 / 时序图。
- **任务排序、分组与编号**：仅作用于渲染顺序的 **排序 / 分组**（不改变源码顺序），并支持右对齐任务编号（**按源码顺序** / **按显示顺序** / **每个列表重新编号**）。
- **无头 CLI 自动化**：支持 `tmdcheck agenda --json`、`tmdcheck check-due` 与 `tmdcheck export <file> -o <out.html>`，无需图形界面即可用于脚本、CI 与定时任务。
- **富媒体与附件**：拖放、粘贴或插入图片、音频、视频与录音；默认保存于文档相对媒体目录（`${name}/`，支持 `${name}`、`${file}`、`${dir}` 变量）。
- **语音听写与音频转文字**：支持开关式与按住说话式听写（可在设置中自定义快捷键），右键音频可 **转为文字**，支持 `AUDIO_SRC=<文件>` 指定音频源。

### 打印、导出与同步
- **打印**（`Ctrl+P`）：有序打印机优先级列表，支持 **ACLAS（58mm 热敏）**、**XPrinter（80mm / 标签热敏，自动纸张检测与 `--scale fit`，纯黑白高对比度）** 及通过 WeasyPrint 输出的 **通用 PostScript / CUPS** 队列，支持自由切换经典黑白（LaTeX 风格）与应用主题配色。详见 [`demo/zh_CN/printing.tmd`](demo/zh_CN/printing.tmd)。
- **导出**：保留主题、配色与日程列的独立单文件 HTML（内联本地媒体）与 PDF 导出。
- **日历同步**：支持 iCalendar（`.ics` VTODO）双向导入导出以及 CalDAV 拉取/推送同步。

### 外观、托盘与多语言
- **主题与控件外观**：集成 `vibe-themes` 主题切换、10 种任务指示器外观（方框、圆框、菱形、简标、徽章、方角、胶囊、勾选框、圆环、旗标）、便携自定义颜色（`<span style="...">`）以及分状态的屏幕与打印样式。
- **9 种界面语言**：English、Français、Italiano、Deutsch、Español、简体中文、日本語、한국어 与 العربية（RTL）；配套多语言 `demo/` 示例文档，切换语言时若打开的示例文档未修改会自动重载为对应语言版本。
- **托盘常驻**：可选开启 **关闭后仍作为托盘程序运行**，配合全局显隐快捷键（默认 `Win+Shift+T`）随时呼出。

## 快速上手与命令行选项

```bash
tmdcheck                                     # 打开上次的文件，或空白缓冲区
tmd notes.tmd                                # 在 tmdcheck 中打开文档
tmdcheck --preview notes.md                  # 以预览模式启动
tmdcheck --geom 720x640 --placement tl --opacity 90% notes.md

# 无头 CLI 自动化（无需图形桌面，适用于脚本 / CI / cron）
tmdcheck agenda --open --json ./notes        # 以 JSON 输出工作区未完成任务
tmdcheck check-due ./notes                   # 存在已排期未完成任务时返回退出码 2
tmdcheck export ./notes/plan.tmd -o plan.html
```

| 选项 | 说明 |
| --- | --- |
| `--layout NAME` | 使用指定布局启动：`editor`、`applet`、`desktop`、`panel`、`compiz` 或已保存的布局 |
| `--panel` | 显示常驻桌面的任务面板（Linux） |
| `--preview` | 以预览模式启动 |
| `--geom W[xH]` | 启动窗口尺寸 |
| `-d DIR`，`--project-dir DIR` | 指定文件树根目录 |
| `--placement WHERE` | 启动时在当前显示器上的位置（默认居中或恢复上次保存的位置） |
| `--borderless` | 无系统边框，由程序自绘标题栏 |
| `--opacity NUM` | 窗口不透明度（`0`–`1.0` 或百分数如 `80%`） |
| `-T`，`--topmost` | 窗口始终置顶 |
| `--no-tabs` | 启动时隐藏标签栏 |
| `-h`，`--help` | 显示命令行帮助 |
| `--version` | 显示版本信息 |

## `tmd` 命令行工具

```bash
tmd ls -lR                                   # 递归列出文档
tmd tree ./notes.tmd                         # 显示带编号的标题和任务
tmd wc -a                                    # 统计文档数量及各状态的任务数量
tmd -m check '#project1' '==Release'         # 将匹配的任务标记为已完成
tmd add ./notes.tmd "new task"               # 添加根任务
tmd trends -R --gui                          # 打开趋势图表
```

语法为 `tmd [全局选项] [过滤器] <命令> [过滤器] [选项] ...`。`tmd` 会搜索当前项目、在 **首选项 → 常规** 中配置的默认搜索目录（`~/.config/tmdcheck/search.dirs`）以及 `TMDPATH` 中的目录。详见 [`tmd` 使用指南](crates/tmd-cli/README-zh_CN.md)，或运行 `tmd --help`。

完整的 `tmd` 用法请参阅[命令行指南](demo/zh_CN/commands.tmd)及其[示例文档](demo/commands/)。

## ChronoArchive（`.car`）与 Parlang（`.par`）

打开 `.car` 和 `.par` 文件即可直接编辑，编辑器会按照各自的格式进行语法高亮。PAR 同时支持缩进式大纲和以空行分隔的大纲。

使用**文件 → 另存为**并指定 `.tmd`、`.car` 或 `.par` 扩展名，或在**文件 → 另存为 (.tmd / .car / .par)** 中选择格式，即可双向转换。转换会尽量保留内容和元数据，但从 TMD 转回时可能丢失部分格式。

```bash
tmd convert notes.car -o notes.tmd
tmd convert notes.tmd -o notes.par
tmd convert outline.par --to car
```

参见示例 [`demo/zh_CN/chronoarchive.car`](demo/zh_CN/chronoarchive.car)、[`demo/zh_CN/parlang.par`](demo/zh_CN/parlang.par)（缩进式）和 [`demo/zh_CN/parlang-nested.par`](demo/zh_CN/parlang-nested.par)（以空行分隔）。

## 布局与桌面面板

```bash
tmdcheck --layout editor today.tmd     # 完整编辑器
tmdcheck --layout applet today.tmd     # 置顶的浮动任务清单
tmdcheck --layout desktop today.tmd    # 位于其他窗口下方、显示在所有工作区的桌面挂件
tmdcheck --layout panel today.tmd      # 按 Escape 或失去焦点时隐藏的弹出窗口
tmdcheck --layout compiz today.tmd     # Compiz 挂件层窗口
tmdcheck --panel today.tmd             # 显示常驻桌面的任务面板
```

通过 **视图 → 布局** 切换布局时，当前文档保持打开。每种布局会分别记住自己的大小和位置。**视图 → 布局 → 管理布局…** 可将当前布局命名保存，并设置局部和全局快捷键。

布局保存在 `~/.config/tmdcheck/state.json`（或 `$XDG_CONFIG_HOME/tmdcheck` 下）。手动编辑此文件前请关闭 TMDCheck。自定义布局默认继承 `applet`，也可以用 `base` 指定其他内置布局；使用内置布局的名称会覆盖该预设。

```json
{
  "layouts": {
    "notes": {
      "base": "desktop",
      "view": "preview",
      "geometry": "400x500",
      "placement": "br",
      "opacity": 0.9,
      "shortcut": "Ctrl+Alt+Shift+9",
      "globalShortcut": "Ctrl+Alt+Super+9"
    }
  }
}
```

使用 Compiz 时，启用 **Widget Layer** 插件，并将窗口匹配条件设为 `role=tmdcheck-widget`。

在 Linux 上，轻量级 GTK3 小程序 `tmdcheck-panel` 会显示未完成任务的数量。点击它可以查看和勾选任务、切换文档或打开编辑器。

- **MATE 面板**：右键点击面板，选择 **添加到面板…**，然后选择 **TMDCheck**。需要安装 `libmate-panel-applet-4`。
- **其他桌面**：`tmdcheck-panel --indicator` 使用 AppIndicator 或系统托盘。没有可用托盘时，会显示一个小型浮动计数器。
- `tmdcheck-panel --desktop` 显示独立的 GTK 任务面板。
- `tmdcheck-panel --compact` 始终显示小型浮动计数器。
- `tmdcheck-panel --dump [FILE]` 以 JSON 输出任务摘要。

使用 **视图 → 布局 → 最小化到面板**（`Ctrl+Alt+Shift+M`）可隐藏编辑器并显示桌面面板。

### 桌面任务面板

运行 `tmdcheck --panel [FILE]` 或选择 **视图 → 布局 → 显示桌面面板**，可打开一个小型的半透明任务列表。面板始终位于其他应用窗口下方，并显示在所有工作区。拖动面板的拖动手柄、标题或底部可移动面板。可以滚动查看列表，使用 **−** 和 **+** 或 `Ctrl` + 鼠标滚轮缩放，并通过复选框或状态下拉菜单修改任务状态。

面板与主编辑器共享同一个文档，两者可以同时打开。任一视图中的更改都会同步到另一个视图。点击 **打开编辑器** 可在主窗口中打开面板对应的文档。面板会记住位置、大小和缩放比例。

如果 TMDCheck 已在运行，`tmdcheck --panel [FILE]` 会向现有实例发送请求，由该实例创建面板，并沿用现有的托盘图标。每个文档都可以有自己的面板；对同一文档重复执行该命令会复用已有面板。在 Linux 上，可用 `--opacity` 调整面板的透明度，例如 `tmdcheck --panel --opacity 0.8 today.tmd`。

## SDK

其他程序无需启动图形界面，即可读取、查询、编辑和渲染 TMD 文档：

- [Rust SDK](crates/tmd-core/README.md)：`crates/tmd-core`
- [TypeScript SDK](packages/tmd-core/README.md)：`packages/tmd-core`（`@tmd/core`）

两者都提供 `parse`、`query`、`apply` 和 `serialize`，并保留未修改的源文本。

示例请参阅 [SDK 指南](demo/zh_CN/sdk.tmd)。也可以在应用中通过 **文件 → 示例文档…** 打开该指南。

```bash
tmdcheck query ./notes --state open --tag release --json
tmdcheck set today.tmd --id launch-task --state done
```

## 任务与 `.tmd` 语法参考

```markdown
- [ ] 未完成任务 @work #release [ priority:: 1 ]
- [x] 已完成任务 [ est:: 30m ] [ spent:: 25m ]
- [-] 已关闭任务
- [/] 已取消任务
  * [ ] 嵌套子任务 [ started:: 09:00 ] [ due:: 11:30 ]
1. [ ] 有序任务 [ repeat:: every mon,wed 09:00 ]
- [ ] 截止任务 [ due:: 2026-12-30 17:30 ]
- [ ] 保密事项 {.private}
- [ ] 自定义样式任务 #release {.highlight #launch} {color=#0a66c2} [ priority:: 2 ] ^launch-task
```

标准顺序为 `任务文本 {.class} {key=val} [ key:: value ] ^id`：先在任务文本中写入行内 `@负责人` 和 `#标签`，然后依次写入 CSS 修饰符、元数据字段，最后可附加可选的块 ID。CSS 修饰符与任务文本之间需用空白分隔。任务文本中间的花括号和字段仍按普通文本显示。

- **任务标签**：任务文本中的 `#release`（或 `[ tags:: release ]`）用于标记任务，以便筛选和分组。
- **CSS 修饰符**：`{.highlight}` 应用 CSS 类，`{#launch}` 设置 CSS ID，`{color=#0a66c2}` 应用样式。上例中的 `#release` 是任务标签，`{#launch}` 是 CSS ID。
- **日程**：可使用日期（`2026-12-30`）、时间（`17:30`）或两者的组合（`2026-12-30 17:30`）。仅写时间时默认为当天；若时间范围的另一端提供了日期，则使用该日期。
- **生命周期**：`[ created:: ... ]`、`[ scheduled:: ... ]`、`[ completion:: ... ]` 和 `[ cancelled:: ... ]` 用于记录其他日期。创建、完成和取消日期会自动填写。

围栏代码块中的复选框不会被解析或改写；切换任务状态时会更新对应源码行的状态标记，并记录相应的生命周期日期。  
`.tmd` 文件默认始终启用 TMD 扩展语法，`.md` 文件可在设置中按需开启。

## 常用快捷键

| 分类 | 快捷键 | 功能 |
| --- | --- | --- |
| **视图与文件** | `Ctrl+1` / `2` / `3` | 预览 / 分栏 / 源码 |
| | `F5` / `F11` | 切换设计/运行 · 切换全屏 |
| | `Ctrl+L` | 显示或隐藏文件窗格 |
| | `Ctrl+N` / `Ctrl+T` / `Ctrl+O` | 新建 / 打开文档 |
| | `Ctrl+S` / `Ctrl+Shift+S` | 保存 / 另存为 |
| | `Ctrl+W` / `Ctrl+Q` | 关闭标签 / 退出 |
| | `Ctrl+PageUp` / `PageDown` | 切换上一/下一标签（加 `Shift` 移动标签位置） |
| | `F2` | 就地重命名当前标签文件 |
| **任务（预览）** | `Up` / `Down`（加 `Shift`） | 选择 / 扩展选择任务 |
| | `Space` | 切换完成状态 |
| | `Ctrl+[` / `Ctrl+]` | 切换未勾选 / 已关闭 |
| | `Alt+Up` / `Alt+Down` | 与上一项 / 下一项对调 |
| | `Ctrl+Alt+Up` / `Down` | 复制所选 / 当前行 |
| | `Ctrl+'` / `Ctrl+Alt+P` | 切换 `{.private}` 私密标记 |
| | `Ctrl+Alt+H` / `Ctrl+Alt+C` | 切换显示隐藏项 / 显示已关闭项 |
| **编辑与格式** | `Ctrl+B` / `Ctrl+I` / `Ctrl+U` | 加粗 / 斜体 / 下划线 |
| | `Ctrl+Shift+C` | 文字与背景颜色选择器 |
| | `Ctrl+D` | 删除所选 / 当前行 |
| | `Ctrl+Z` / `Ctrl+Y` | 撤销 / 重做 |
| **工具与窗口** | `Ctrl+F` / `Ctrl+H` | 查找 / 替换 |
| | `Ctrl+K` / `Ctrl+Shift+T` | 快速命令面板 / 跨文件任务日程视图 |
| | `Ctrl+P` / `Ctrl+,` | 打印 / 打开设置 |
| | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | 放大 / 缩小 / 重置缩放 |
| | `Win+Shift+T` | 全局显示/隐藏窗口（可在设置中修改） |
| **布局** | `Ctrl+Alt+Shift+1` … `5` | 编辑器 / 浮动小工具 / 桌面挂件 / 面板弹出窗口 / Compiz 挂件 |
| | `Ctrl+Alt+Shift+L` | 下一个布局 |
| | `Ctrl+Alt+Shift+M` | 最小化到面板（Linux） |

## 设置概览

按 `Ctrl+,` 或点击 **视图 → 设置** 打开：
- **常规**：单实例、托盘图标、关闭后仍作为托盘程序运行、多标签、自动保存、变更记录、文档相对媒体目录（默认 `${name}`）、全局显隐快捷键、语音开关与按住说话按键。
- **外观**：界面语言、主题、缩进大小（`sp`/`ch`/`tab`）、文档边距、日程显示位置及任务指示器形状。
- **样式 / 打印样式**：按类别（默认、悬停）、任务状态（完成、关闭、取消）与日程状态（已逾期、即刻到期、紧急、即将到期、进行中、今日、明日、本周、未来、未排期）分别配置字体、字号、字形与前/背景色。
- **打印**：是否按主题样式打印、默认打印字号（`8pt`）及有序打印机列表（Aclas、Xprinter、通用）。

## 构建、测试与打包

### 构建依赖（Debian / Ubuntu）

```bash
sudo apt install meson ninja-build gettext asciidoctor \
    rustc cargo nodejs pkg-config \
    libgtk-3-dev libwebkit2gtk-4.1-dev librsvg2-dev \
    libayatana-appindicator3-dev libssl-dev
```

需要 `rustc` ≥ 1.85 与 `pnpm`。设置了 `http_proxy` / `https_proxy` 时，pnpm 与 Cargo 的网络获取会自动走代理。

### 构建与测试

```bash
meson setup build
ninja -C build
meson test -C build
```

Meson 通过 `scripts/build-gui.sh` 构建 Vite 前端与 Tauri 发行版二进制，并通过 `cargo test` 运行 Rust 单元测试。

### Windows

![Windows 11 上的 TMDCheck 桌面应用和桌面任务面板](docs/screenshots/windows-11.png)

从 [GitHub 发布页面](https://github.com/lenik/tmdcheck/releases) 下载并解压
`*-portable.zip` Windows 软件包。运行 `bin\tmdcheck.exe` 启动桌面应用，运行
`bin\tmd.exe --help` 查看命令行工具的用法。桌面应用使用 Windows 11 自带的
Microsoft Edge WebView2。设置保存在 `%USERPROFILE%\.config\tmdcheck`；
`TMDPATH` 中的多个目录用 `;` 分隔。

在安装了 MinGW-w64 的 Linux 上交叉编译：

```bash
rustup target add x86_64-pc-windows-gnu
zfr package --only mingw -U
```

详情见 [Windows 打包说明](packaging/win32/README.md)。

### i18n（gettext）

命令行 `--help` / `--version` 翻译目录位于 `po/`（建议 `po/LINGUAS` 覆盖：`ar bn de es fr hi id it ja ko pt ru sv ta te th tr ur vi zh_CN zh_TW`）。安装后从系统 locale 目录加载；开发态优先使用 `build/po`。

```bash
ninja -C build posync
LANGUAGE=zh_CN build/tmdcheck --help
```

### 安装与 Debian 打包

```bash
meson install -C build
ninja -C build install-symlinks      # 开发态符号链接
ninja -C build uninstall-symlinks

dpkg-buildpackage -us -uc            # 构建 .deb 安装包
```

## 许可证

Copyright (C) 2026 Lenik (谢继雷) <tmdcheck@bodz.net>

采用 **AGPL-3.0-or-later** 许可。  
本项目明确反对 AI 剥削与 AI 霸权，反对无脑 MIT 式许可证和政治愚蠢的 BSD 式许可证。  
完整文本及项目补充条款见 `LICENSE`。
