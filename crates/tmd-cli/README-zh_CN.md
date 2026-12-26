# tmd 命令行工具

`tmd` 使用 [Rust SDK](../tmd-core/README.md) 读取和编辑 TMD 文档。

```text
tmd [全局选项] [过滤器] <命令> [过滤器] [选项] ...
```

```bash
cargo build --release --manifest-path crates/tmd-cli/Cargo.toml
```

Meson 会将 `tmd` 与 TMDCheck 一起构建和安装。不带参数运行 `tmd` 会显示帮助信息。要在桌面应用程序中打开文档，请使用 `tmdcheck notes.tmd`。

## 过滤器

过滤器可以放在命令之前或之后。不同的过滤器按“与”组合；多个路径、多个大纲编号或同一级别的多个标题会选择其中任意一项。

| 过滤器 | 选择范围 |
| --- | --- |
| `'#project1'` | 带有 `project1` 标签的任务。`#` 需要加引号，因为 shell 会将其视为注释的开始。 |
| `@alice` | 分配给 Alice 的任务 |
| `/text` | 包含该文本的标题和任务，不区分大小写 |
| `=Title`、`==Title`、`===Title` | 对应级别的标题及其章节中的全部内容 |
| `./doc1.tmd`、`../notes/` | 文档或目录 |
| `--file /home/user/doc1.tmd` | 绝对路径 |
| `:1.2` | 大纲项：第一个顶层项下的第二个子项，无论这些项是标题还是任务 |
| `^launch-task` | 按 ID 选择任务 |
| `'!#later'` | 不匹配后续标签、负责人或文本过滤器的任务 |

只读命令还支持 `--open`、`--completed`、`--closed`、`--canceled`、`--finished`、`--state`、`--priority` 和 `--due`。

## 命令

| 命令 | 用途 |
| --- | --- |
| `ls`、`list` | 列出文档（`-R`、`-a`、`-l`）；提供任务过滤器时列出任务 |
| `tree` | 以树形显示文档、标题和任务，并附带编号 |
| `find` | 使用 `-name`、`-iname`、`-path` 和 `-type` 查找文档、目录或任务 |
| `grep`、`rg` | 搜索文档中的行；`rg` 默认忽略大小写，除非搜索模式包含大写字母 |
| `wc` | 统计文档、根任务以及递归包含的全部任务；`-a` 按状态分别统计 |
| `trends` | 生成包含趋势图和数据表格的 TMD 文档；`--gui` 用 TMDCheck 打开该文档 |
| `stats`、`tags`、`assignees`、`agenda` | 显示分组统计、标签、负责人和即将到期的任务 |
| `cat` | 输出所选文档或条目的源码 |
| `edit` | 在编辑器中打开所选文档 |
| `print` | 打印所选内容；`--preview` 打开打印预览 |
| `export` | 导出为 Markdown、HTML、PDF、JSON、CSV 或 iCalendar |
| `convert` | 在 TMD、ChronoArchive（`.car`）和 Parlang（`.par`）之间转换，例如 `tmd convert notes.car -o notes.tmd` |
| `check`、`toggle` | 使用 `--completion`、`--canceled`、`--closed` 或 `--open` 更改任务状态 |
| `add` | 添加根任务或子任务 |
| `remove`、`rename`、`note` | 删除任务、重命名任务或添加备注 |
| `set`、`tag`、`untag`、`assign` | 更改元数据、标签和负责人 |
| `move`、`copy`、`sort`、`archive` | 在文档内或文档之间整理任务 |
| `new` | 创建文档 |
| `lint` | 检查重复的 ID 和不一致的任务 |
| `index`、`paths` | 查看索引和搜索路径 |
| `undo` | 撤销最近一次命令行编辑 |
| `completion` | 输出 bash、zsh 或 fish 的补全脚本 |

运行 `tmd help <命令>` 可查看该命令的选项。如果要输入以过滤器字符开头的普通文本，请将其放在 `--` 之后。

## 示例

```bash
tmd ls -lR
tmd tree ./project1.tmd
tmd wc -a
tmd wc --completed --closed

tmd ./project1.tmd :1.2 check
tmd -m check '#project1'
tmd -m check '#project1' '==Release' --canceled
tmd -m add '#project1' "new subtask"
tmd add ./doc1.tmd "new task" --due tomorrow

tmd --dry-run ./doc1.tmd :1.2 remove
tmd ./doc1.tmd :1.2 move --to ./other.tmd
tmd undo

tmd trends -R --gui
tmd print ./doc1.tmd --preview
```

向文档添加任务时，新的根任务会插入到文档最后一个任务之后，并使用该列表中根任务的缩进。如果文档中没有任务，新任务会追加到文件末尾。向所选任务添加任务时，会创建子任务。

默认启用严格模式（`-s`、`--strict`）：编辑命令匹配多个目标时会报错。一个标题算作一个目标，包含该章节中的所有任务。使用 `-m` 或 `--multiple` 可编辑多个目标。`--dry-run` 只显示将要进行的更改，不写入文件。

## 趋势

`tmd trends` 输出一个 TMD 文档，其中包含折线图、柱状图和数据表格。该文档的文件设置会使其以预览模式打开，并显示大纲侧边栏。使用 `-o FILE` 保存文档，或使用 `--gui` 在 TMDCheck 中打开文档。`--dry-run` 只输出文档内容，不保存也不打开文档。

使用 `--days`、`--since`、`--until`、`--by` 和 `--activity` 控制报告内容。`--format` 还支持 `text`、`csv`、`svg`、`html` 和 `json`。

## 搜索路径与索引

`tmd` 会合并搜索当前项目目录、默认搜索目录、`TMDPATH` 中的目录以及通过 `--path DIR` 添加的目录。如果这些目录都不存在，则搜索当前目录。

可在 **首选项 → 常规** 中设置默认搜索目录，也可以直接将这些目录写入 `~/.config/tmdcheck/search.dirs`（或 `$XDG_CONFIG_HOME/tmdcheck/search.dirs`），每行一个目录。路径可以以 `~/` 开头。空行和以 `#` 开头的行会被忽略。在 Linux 和 macOS 上，`TMDPATH` 是以冒号分隔的目录列表。项目目录通过 `.tmdcheck` 或 `.git` 识别；`-C DIR` 可明确指定项目目录。

SQLite 索引默认位于 `~/.cache/tmdcheck/index-<hash>.db`；如果设置了 `XDG_CACHE_HOME`，则位于其下的对应目录。哈希值由规范化后的当前目录、项目目录和搜索路径计算得出，与这些路径的顺序无关。可使用 `--index-db DB` 或 `TMD_INDEX_DB` 指定其他位置。

每个命令都会自动同步索引。目录的修改时间决定是否需要重新列出该目录，文件元数据决定是否需要重新读取文档。`tmd index --status` 显示同步结果，`tmd index --rebuild` 重建索引。
