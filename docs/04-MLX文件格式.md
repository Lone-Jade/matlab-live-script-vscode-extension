# 04 MLX 文件格式

[官方文档](https://www.mathworks.com/help/matlab/matlab_prog/file-format-for-live-scripts.html)确认二进制 Live Code 以 OPC 组织 ZIP 包。下述 XML 结构来自 [MatLivre 样本研究](https://github.com/campuslivre/matlivre/blob/cac17447d4d7af7c1a5919a7ad6e29e478ea2493/docs/SPEC-live-script.md) 和 [本机检查](01-技术调研报告.md)，不代表完整公开的跨版本规范。

## 部件与读取顺序

| 常见包内路径 | 解释和处理 |
|---|---|
| `[Content_Types].xml` | 默认类型和覆盖声明，保留未知条目 |
| `_rels/.rels` | 根关系，按关系类型定位正文和输出，不假定 rId 固定 |
| `matlab/document.xml` | 文档段落、代码、样式和控件 |
| `matlab/output.xml` | 布局、历史输出和语句区域。缺失时仍尝试显示可读正文 |
| `metadata/coreProperties.xml` | 创建、修改时间等核心信息 |
| `metadata/mwcoreProperties.xml`、`metadata/mwcorePropertiesExtension.xml` | MATLAB Release 和版本，不强制改写为当前运行环境 |
| `metadata/mwcorePropertiesReleaseInfo.xml` | 在本机八部件样本中存在，须保留 |
| 其他部件及关系 | 保留名称、内容和引用，不访问外部目标 |

解包前检查条目数、解压大小、压缩比、重复名称和路径越界，在实际读取时继续限制输出字节。禁用 XML 外部实体和外部资源加载。遇到结构歧义时输出诊断，不能用空白文档掩盖解析错误。

## 正文与控件

按命名空间解析 `w:document / w:body / w:p`。前缀仅作示意。

- 段落属性 `w:pPr/w:pStyle` 决定标题、正文或代码。保留原始样式名称和未识别属性。分节依赖 `w:sectPr`，带内容段落先记录内容再分节。
- 文本由多个 `w:r/w:t` 片段组成，保留 `w:rPr`、换行、制表符、超链接、书签和嵌套结构。不能仅保存拼接后的字符串。
- 代码可跨多行并使用 CDATA。记录源 XML 位置，保留原始尾部空白。写回含 `]]>` 的内容时拆分 CDATA，并用重读结果验证。
- 控件可出现在 `mc:AlternateContent` 下的 `w:customXml`。保留 context、text、起止行列和未知属性。先用原代码字面量验证范围，再允许编辑。多行、边界含义不明或位置失配时锁定相关修改。
- 区分原始字节偏移、Unicode 字符位置与编辑器 UTF-16 列。文档内 ID 只用于当前加载周期。

## 历史输出

```mermaid
flowchart LR
    Block["代码块与行号"] --> Region["regionArray 中的语句区域"]
    Region --> Index["outputIndexes"]
    Index --> Output["outputArray"]
    Output --> Text["文本和截断信息"]
    Output --> Figure["图形和尺寸"]
    Output --> Other["其他输出占位"]
```

在样本的 embeddedOutputs 下，metaData 记录布局，regionArray 的元素带有 code、startLine、endLine 和 outputIndexes。code 节点可含 regionString、regionNumber、sectionBreak 和 endOfSection。结合文本、行号、索引和图形区域交叉检查，不能按块与输出的出现顺序强制配对。

figureUri 可能内嵌 Base64 PNG。检查媒体类型、签名、尺寸和解码上限。未能确认归属的结果在独立历史区域显示。保留未知数据，不把它解释为可执行网页。

## R2025a 带结果副本

以下约定来自自建 R2025a 样本和三轮 Live Editor 另存验证。仅对内部版本为 R2025a、手动执行、代码可见、输出状态为 ready 或 error 的已知布局开放。未知文档结构、受保护对象或无法解析的结果区会阻止写入。其他版本继续用已有的阅读和另存无结果副本流程。

| 字段 | 写入规则 |
|---|---|
| `startLine`、`endLine` | 从 0 开始的文档行，含首尾。每个正文段落或分节占一行，代码按换行拆分，空行保留 |
| `lineNumbers` | 从 1 开始的纯代码行。块级汇总使用该块的最后一行 |
| `regionNumber`、`outputIndexes` | 均从 0 开始。每个有有效结果的块生成一个区域。区域按文档顺序排列，首尾标记对应本次写入的区域序列 |
| `outputData` | 文本用 XML 转义，截断和错误标记属于文本。静态图使用 PNG 数据 URI，生成独立图形 UUID，记录像素尺寸和所属区域编号 |

保存先重建正文，再解析实际段落数量。按代码块顺序匹配编辑态稳定编号与重新解析后的编号。读取 R2025a 无 `regionString` 的区域时，只有首尾行都落在同一代码块内才归属。相同代码可以出现在多个位置。无法确定归属的输出保留在独立历史区域。

生成副本前校验区域、输出索引、文本和图形字节、代码、控件、包条目及未知部件。保存预览只使用宿主结果。用户确认后检查工作区信任、会话、修订号和结果对象，在同目录校验临时文件并独占创建目标。保存不启动 MATLAB，不重新执行。原生重开和导出属于版本验收流程。

## 保存与失败保护

1. 打开时存储原始字节快照、哈希、关系图和未知节点。没有编辑时不重写文件。
2. 确认目标仍与打开时一致，冲突时保留内存修改并提示比较或另存。只允许已验证结构的局部补丁。
3. 评估补丁对控件、语句行号和输出索引的影响。关联不确定时阻止覆盖，提示用户选择已支持的另存或取消路径。绝不静默清空历史结果。
4. 在同目录构造临时副本。重新检查 ZIP、XML、内部引用、文档语义和未编辑部件解压哈希。写入期间继续编辑的内容保留为新修订。
5. 在替换前再次检查目标，保留可恢复备份。只在可保证安全替换的文件系统上覆盖。失败时保留有效原件与未保存编辑。
6. 成功后更新基线快照。每种新增写入能力先在副本上通过 [往返测试](06-测试与验收标准.md) 和 MATLAB 原生重开验证。
