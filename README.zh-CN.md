# MATLAB Live Script for VS Code

[English](README.md) · [验收报告](docs/30-v0.13验收报告.md) · [GitHub 预览版](https://github.com/Lone-Jade/matlab-live-script-vscode-extension/releases/tag/v0.13.0)

## v0.13.0 预览版

从预览版附件下载未签名的 VSIX 和 SHA-256 校验文件。安装前核对摘要，先用文档副本试用。

脚本与局部函数可以同块编写。单独运行调用方时会加载所需的函数定义，跳过其他块的脚本语句。支持嵌套、递归、参数验证和多输出。

已有的平滑、归一化、去趋势和缺失数据任务可在识别成功后修改参数。输入数值向量名或选择普通表的单个数值列，核对生成代码后点击运行。删除缺失行时，独立时间向量保持不变，可用删除标记同步时间。

首批适配手动运行、标准输出名、未开启任务内绘图的部分布局。支持移动平均与中位数、标准化与缩放、均值中心化、一阶或二阶趋势、查找缺失值、线性填充和删除。遇到不支持的任务，可确认后仅运行之前的步骤。未验证的保存组合请另存副本。

![平滑数据](docs/images/tasks-013-zh-cn.png)

正文默认可视化，支持 Markdown 切换、图片与普通表格、全文查找替换，以及带预览和整体撤销的工作区重命名。

支持 R2024b 和 R2025a 同版保存、智能保留历史输出及双向转换副本。

可在运行时侧栏为每份文档选择 MATLAB 版本。多个会话依次启动，就绪后可并行运行。

在 VS Code 中开发 MATLAB 脚本、阅读和编辑二进制 Live Script，并用真实 MATLAB 会话执行代码。本项目独立维护，普通 .m 文件的运行与语言服务建议使用 MathWorks 官方扩展。

首次运行自动使用唯一匹配环境，多个匹配环境首次选择并记住。设置 `matlabLiveScript.defaultRelease` 可指定默认版本，侧栏切换只影响当前文档。非标准安装路径和独立 Python 解释器可分别添加到 `matlabLiveScript.roots` 和 `matlabLiveScript.interpreters`。详见[配置说明](resources/README.md)。

文档按需显示编辑器和图形，离线加载公式。支持离线阅读、编辑和受限保存，按需启动 MATLAB，运行代码块、原生分节或整个文档。新图形在对应代码块下显示，点击变量名可分页查看矩阵与表格。每份 .mlx 独立维护变量，分屏共享同一会话。普通 .m 文件仍由已有编辑器处理。

扩展界面跟随 VS Code 显示语言，支持简体中文和英文，其他语言使用英文。通过命令面板的 `Configure Display Language` 切换并重启窗口。用户文档、图题、变量名及 MATLAB 输出保留原文。

![简体中文浅色主题下的阻尼振荡实验](docs/images/zh-cn-light.png)

## 从这里开始

从源码构建时，在项目根目录用 Node.js 24 和 npm 依次运行 `npm ci` 和 `npm run package`。安装包不纳入 Git。已有安装包可跳过构建。

在 Microsoft VS Code 的扩展面板中选择“…” → “从 VSIX 安装…”，选择 `matlab-live-script-0.13.0.vsix`。安装后打开本地 .mlx 文件。离线阅读和编辑无需 Python、MATLAB 或 MathWorks 官方扩展。

如果首次冷启动时 VS Code 已经显示二进制文本提示，等窗口加载后关闭并重开文件，或在标签页右键选择“重新打开方式” → “MATLAB Live Script Editor”。更多操作见 [编辑器使用说明](resources/README.md)。

命令面板选择“MATLAB Live Script: 新建空白 MLX”，或点击现有文档的代码与正文进行编辑。仅受信任工作区的本地文件可编辑。仅对通过结构检查的 R2024b、R2025a 无结果或受支持的历史结果文件开放直接保存。含历史输出时仍可另存无结果副本。

## 编辑与工作区命令

![正文公式、嵌入图片及大纲搜索](docs/images/authoring-012-zh-cn.png)

- 点击正文默认进入可视化编辑。用工具栏切换 Markdown 编辑链接与公式。方括号中的 mlx 标记对应受保护的原生片段，请原样保留。复杂结构继续只读。
- 插入 PNG 或 JPEG 后可调整尺寸，也可以粘贴或拖入。图片会成为当前块后的独立块。每张限制 6 MiB 和 1600 万像素。普通表格支持编辑文本和在末尾增删行列。删除图片块后，旧资源可能仍留在原包中。
- 用 Ctrl+F 或“大纲与搜索”查看章节，按区分大小写的文本或正则搜索。替换文本按字面量处理，跳过零长度、表格、控件和受保护块。超过 5000 个匹配或超时时请缩小范围。一次撤销可恢复整批替换。缩进和内置参数提示只覆盖常用语法。
- 在命令面板输入“预览工作区引用”或“重命名工作区符号”，输入标识符并选择定义。扫描受信任本地工作区的 .m 和 .mlx，排除 .git、node_modules、.vscode-test。保存涉及的脏文件后重新检查差异。只有明确确认才会写入。动态调用、歧义、扫描不全或无法安全保存时请人工处理。
- “撤销工作区重命名”可恢复本窗口最近一次操作前的已保存文件。后续修改会阻止覆盖。异常中断请通过“查看重命名备份”核对 manifest.json 和 .bak。备份保存在扩展全局存储，包含源文件和路径，请妥善保管。

## 另存带结果副本

使用匹配的会话在支持的 R2024b、R2025a 文档中运行一个或多个块，待会话就绪后点击“另存带结果副本”。核对将保存和排除的项目，选择尚不存在的文件名。新标签会显示副本，原标签及未保存修改保留。详见[保存说明](resources/README.md#另存带结果副本)。

## MATLAB Runtime

点击状态栏的 MATLAB 打开运行时面板。浏览文件、查看侧栏和开启控件自动运行均不会启动 MATLAB。首次执行或点击“启动 MATLAB”（Start MATLAB） 才启动独立 Python 和 MATLAB 进程。关闭最后一个文档标签将释放会话。工作目录初始为所属工作区根目录，之后保留 cd 的结果。具体环境配置和快捷键见 [运行指南](resources/README.md)。

## 智能编辑

输入两个字符或按 Ctrl+Space 补全，按 F12 或 Ctrl+单击跳到定义。打开工作区文件夹可检索 .m 公共函数。点击“问题”查看和定位诊断。基础分析可离线使用，已连接的 MATLAB 能检查尚未保存的代码。详情见[智能代码编辑](resources/README.md#智能代码编辑)。

## 交互控件

在代码块下通过“+ 控件”添加参数或运行按钮。每次打开文档，“控件自动运行”默认关闭。检查代码后再开启，调节参数即可按配置执行并更新图形。运行按钮可独立点击。隐藏代码后仍能调参和查看输出。详见[使用说明](resources/README.md#交互控件)。

## 兼容性与限制

| 环境 | 已测范围 |
|---|---|
| Windows x64 | Microsoft VS Code 桌面版，Python 3.11，显式配置的 [R2024b 和 R2025a Engine](docs/25-双版本运行测试.md) |
| WSL Ubuntu 24.04 x64 | 离线单测、路径测试、构建和打包 |
| macOS Apple Silicon | 已准备 CI，未实机验证 |
| Remote SSH、WSL 远程宿主和浏览器 | 不承诺完整执行支持 |

大文档在视口前后各预载约一屏，快速滚动时短暂显示纯文本。离屏内容可能无法通过浏览器全文查找。公式按首次需要加载。每个局部函数完整写在一个块内，函数定义和结尾的 `end` 分别独占一行。运行调用处即可使用当前文档的函数。详见[平台说明](docs/22-跨平台兼容性.md)。

首次运行建议在独立环境安装匹配 MATLAB 的 Engine，再将 `matlabLiveScript.pythonPath` 与 `matlabLiveScript.matlabRoot` 设为本机绝对路径。用命令面板检查环境，可手动复制脱敏报告。Ctrl+Enter 运行本块，Shift+Enter 运行并前进，Ctrl+Shift+Enter 运行本节，Ctrl+Alt+Enter 运行全文。

## 调试与验证

使用 Microsoft VS Code 打开 [工作区](MATLAB-Live-Script.code-workspace)。开发环境使用 Node.js 24 和 npm，在项目根目录运行 `npm ci`。按 F5 选择“调试 MLX 编辑器”，等扩展开发宿主打开后再选择文件。修改源码后可用 `npm run watch` 配合重新加载开发宿主。

| 命令 | 用途 |
|---|---|
| `npm run build` | 生成扩展、Webview 和第三方组件声明 |
| `npm run typecheck`、`npm test` | 检查类型，运行自建样本及本机可用的 MATLAB 示例测试 |
| `npm run test:integration` | 独立 VS Code 开发宿主中测试默认打开、分屏、重开及 .m 关联 |
| `npm run test:smart -- --zh-cn`、`npm run test:smart -- --dark --engine` | 检查补全、问题定位、跨文件跳转，可选实测 MATLAB 深度检查 |
| `npm run test:controls -- --zh-cn`、`npm run test:controls -- --dark` | 在独立中文浅色和英文深色窗口中检查参数、执行、绘图和保存，需本地 Engine |
| `npm run test:ui` | 在隔离的 Windows VS Code 开发窗口检查浅色界面并保存截图 |
| `node tests/e2e/reader.mjs --dark` | 构建完成后检查深色界面，结果保存在 test-results |
| `npm run test:runtime` | 真实 Engine 和 VS Code 浅色主题验收，深色使用 `node tests/e2e/runtime.mjs --dark` |
| `npm run test:output` | 真实 Engine 图形、数据分页与分屏交互，深色使用 `node tests/e2e/output.mjs --dark` |
| `node tests/e2e/reader.mjs --zh-cn`、`node tests/e2e/output.mjs --zh-cn` | 构建后在隔离窗口验证简中编辑及运行。默认测试英文，添加 `--dark` 切换深色主题。简中需已安装的 VS Code 中文语言包，见[验收说明](docs/15-v0.5验收报告.md) |
| `npm run package` | 类型检查、构建和本地 VSIX 打包，不安装或发布 |

实机测试用 `VSCODE_EXECUTABLE` 指定 Microsoft VS Code 可执行文件，用 `MATLAB_ROOT` 指定包含自带示例的 MATLAB 安装根目录。可设置同名环境变量，或将这两个键和路径字符串写入本地 `.local/test-paths.json`。环境变量优先。缺少示例时对应单测会跳过，实机测试需准备示例文件。扩展运行时不依赖这些路径。

本扩展采用 [MIT 许可证](LICENSE)。随包组件保留各自的[第三方许可](THIRD_PARTY_NOTICES.md)。运行 MATLAB 代码需另行安装 MATLAB 并取得相应授权。

使用 `npm run ci` 执行离线测试、平台测试、类型检查、打包及审查。准备 0.11.0、0.12.0 和 0.13.0 三个 VSIX 并指定 `VSCODE_EXECUTABLE`，运行 `npm run test:installed` 验证隔离安装。按[双版本复测说明](docs/26-v0.10验收报告.md)配置后追加 `-- --versions` 验证切换。完整的 `-- --engine` 还需要中文语言包、演示文件、MATLAB 和本机 Engine。性能测试见[复测说明](benchmark/README.md)。

## 文档索引

- [v0.11 文件往返与保存兼容性](docs/28-v0.11验收报告.md)
- [v0.12 正文编辑与跨文件重命名](docs/29-v0.12验收报告.md)

| 想了解的内容 | 文档 |
|---|---|
| 用户需求和版本目标 | [00 项目目标](docs/00-项目目标.md) |
| 参考仓库、取舍和本机样本 | [01 技术调研报告](docs/01-技术调研报告.md) |
| 数据流、模块边界和接口 | [02 总体架构设计](docs/02-总体架构设计.md) |
| 每个阶段交付什么 | [03 分阶段开发计划](docs/03-分阶段开发计划.md) |
| 文件结构与保真保存 | [04 MLX 文件格式](docs/04-MLX文件格式.md) |
| Engine、Workspace 和图形 | [05 MATLAB 引擎设计](docs/05-MATLAB引擎设计.md) |
| 如何判断功能可发布 | [06 测试与验收标准](docs/06-测试与验收标准.md) |
| 支持范围和主要风险 | [07 风险与兼容性](docs/07-风险与兼容性.md) |
| 已验证的工作、下一步 | [08 开发进度](docs/08-开发进度.md) |
| 源码快照及使用条件 | [09 参考项目与许可证](docs/09-参考项目与许可证.md) |
| 已测环境、结果与限制 | [10 v0.1 验收报告](docs/10-v0.1验收报告.md) |
| 编辑器实测与复现方法 | [11 v0.2 验收报告](docs/11-v0.2验收报告.md) |
| Engine 和状态栏验收 | [12 v0.3 验收报告](docs/12-v0.3验收报告.md) |
| 界面语言与回退规则 | [13 国际化计划](docs/13-多语言与国际化设计.md) |
| 运行绘图与数据页验收 | [14 v0.4 验收报告](docs/14-v0.4验收报告.md) |
| 简中和英文测试 | [15 v0.5 验收报告](docs/15-v0.5验收报告.md) |
| 控件调度与原生保存 | [16 控件执行设计](docs/16-控件执行设计.md) |
| 控件联动和往返验证 | [17 v0.6 验收报告](docs/17-v0.6验收报告.md) |
| 补全、跳转及分析流程 | [18 智能编辑设计](docs/18-智能编辑设计.md) |
| 智能编辑与回归测试 | [19 v0.7 验收报告](docs/19-v0.7验收报告.md) |
| 带结果副本与 R2025a 往返验证 | [20 v0.8 验收报告](docs/20-v0.8验收报告.md) |

更多资料见[性能基准](docs/21-性能优化与基准测试.md)、[公开前检查](docs/23-GitHub公开检查清单.md)和[本地验收](docs/30-v0.13验收报告.md)。

## 目录导览

| 目录 | 用途 |
|---|---|
| `src/` | 扩展宿主、Custom Editor、MLX 读写、执行与语言服务 |
| `shared/` | 文档模型、编辑器与 Engine 消息契约 |
| `webview/src/` | 编辑器组件、渲染、状态和样式 |
| `python/bridge/`、`matlab/+mlxbridge/` | Engine 子进程和 MATLAB 辅助函数 |
| `tests/`、`python/tests/`、`matlab/tests/` | 样本、单元、集成、往返和端到端测试 |
| `rust/` | 预留性能优化实验 |
| `scripts/`、`resources/` | 工程脚本、图标和主题 |

开发前阅读 [协作约定](AGENTS.md)。完成阶段后更新 [开发进度](docs/08-开发进度.md) 和 [变更记录](CHANGELOG.md)。
