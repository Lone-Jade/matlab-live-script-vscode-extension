# MATLAB Live Script Editor

在 Microsoft VS Code 桌面版离线阅读和编辑 MATLAB Live Script（.mlx）。阅读、编辑和保存无需安装 Python 或 MATLAB。运行需要本地 MATLAB 和匹配的 MATLAB Engine for Python。普通 .m 文件仍由原来的编辑器处理。

## 开始使用

- 在命令面板选择“MATLAB Live Script: 新建空白 MLX”，指定尚不存在的文件名。也可以直接打开本地文档。若出现二进制提示，在标签页的“重新打开方式”中选择 MATLAB Live Script Editor。
- 在受信任的工作区，点击代码直接编辑。Ctrl+F 查找替换，Tab 缩进，Ctrl+Z 撤销，Ctrl+Y 重做。点击代码标题折叠本块。“隐藏代码”保留正文和历史输出。
- 选中一个块后，使用顶部工具栏在其后插入代码、Markdown 或分节。悬停块上方可拖动、上移、下移、复制或删除。受保护的块保留原文。
- 点击正文以编辑 Markdown，预览同步显示在下方。支持一至四级标题、粗体、斜体、行内代码、单层列表、HTTP(S) 链接、行内公式 `$x^2$` 和独立公式 `$$x^2$$`。独立公式前后请留空行。预览不打开链接或加载远程图片。
- 点击代码块的“+ 控件”，设置变量名、标签和初值。滑块可设置上下限和步长，下拉框每行输入“标签 | 值”。赋值追加在当前代码末尾。输入框和选项使用 MATLAB 表达式，字符串需自行加引号。调节控件会同步代码。“×”解除绑定并保留代码。
- 静态图形支持缩放。原文件中已保存的图形与文本标为历史结果。文件中原有的按钮和 Live Task 仅展示。调整值控件不自动执行。

## MATLAB Runtime

打开文档或 Runtime 侧栏不会启动 Python 或 MATLAB。在受信任的本地工作区点击 Run、运行本节、Run All 或侧栏 Start MATLAB，才会为这份文档启动独立会话。执行前请检查代码，MATLAB 与当前账户有相同的文件访问权限。

- 点击底部 MATLAB 状态栏可打开侧栏，查看状态、版本、会话、当前目录和变量。每份文档首次启动会占用额外的内存和 MATLAB 许可资源。同一文档分屏共享会话。
- 在代码块内按 Ctrl+Enter 运行本块，Shift+Enter 运行并跳至下一个代码块，Ctrl+Shift+Enter 运行当前原生分节，Ctrl+Alt+Enter 运行全部。运行使用编辑器中的文本，包括未保存的更改。逐块执行，遇错停止。不要把一个循环拆到多个块。局部函数和 Live Task 请在 MATLAB 里运行。
- Stop 请求停止，等待 MATLAB 确认。启动中按 Stop 会取消待执行的代码，待启动完成后保留空闲会话。计算中修改文档会让当前块完成，后续块停止，结果标为过期。工作区可能仍有已完成的赋值。
- 当前目录初始为所属工作区根目录，工作区外文件使用所在文件夹。支持脚本 cd、Change Directory 和 Reset to Workspace Root。重置目录保留变量。
- Restart MATLAB、Disconnect 或关闭最后一个文档标签会丢弃对应会话的变量。运行结果只存于内存，历史结果单独显示。运行不会把新结果写入原文件。

### 查看图形和变量

1. 在一个代码块中输入下列示例并点击 Run。首次启动和首次绘图可能较慢。

```matlab
t = (0:0.02:6)';
y = exp(-0.4*t).*cos(2*pi*t);
T = table(t,y);
M = reshape(1:7500,300,25);
plot(t,y); grid on
```

2. 代码块下显示新增或变化的静态图。可缩放、保存 PNG，或打开仍存在的原生图窗查看最新状态。运行默认隐藏图窗，代码显式指定可见时会显示。每块只捕获结束时的画面，已关闭的图窗无法重新打开。交互式 UI 和动画可能无法完整导出。设置 `matlabLiveScript.figureDpi` 可在下次会话调整分辨率，默认 150，范围 72 到 300。
3. 打开底部 MATLAB Runtime，点击 Variables 中的 T 或 M。数据页只读，每页最多 100 行、20 列。用箭头翻页，或输入从 1 开始的行列号后点击跳转。拖选当前页的矩形区域，按 Ctrl+C 或点击复制选区，也可复制整页。复制内容为屏幕上的值，以制表符分隔，不包含行列标题。长文本会截断。向电子表格粘贴外部数据时注意按文本导入，避免将字符串解释为公式。
4. 变量摘要最多列出 500 项。高维数组和不支持的对象只显示摘要。重新运行后点击刷新以回到首页。关闭原文档后，数据页只保留已读取的一页，仍可复制。新图形和数据页操作跟随 VS Code 的简体中文或英文设置，其他语言回退到英文。

### 配置运行环境

Windows 下使用 MATLAB R2025a 时，先在 Conda 终端建立隔离环境。将示例中的 MATLAB_ROOT 替换为安装根目录。

```powershell
conda create -n matlab-mlx python=3.11 pip setuptools wheel
conda activate matlab-mlx
python -m pip install --no-build-isolation "MATLAB_ROOT/extern/engines/python"
```

扩展查找名为 matlab-mlx 的 Conda 环境，未找到时尝试 PATH 上的 Python。也可以在 VS Code 用户设置中将 `matlabLiveScript.pythonPath` 指向该环境的解释器，并将 `matlabLiveScript.matlabRoot` 设为 MATLAB 安装根目录。多个版本并存时请明确设置这两项。命令“MATLAB Live Script: 检查 Engine 环境”仅运行 Python 元数据检查，不启动 MATLAB，不验证许可证。

## 保存与恢复

Ctrl+S 可保存通过结构检查的无结果 R2025a 文件。保存前会核对磁盘内容，备份旧文件，在同目录写入临时文件并校验后替换。可用命令“MATLAB Live Script: 从备份恢复为副本”恢复到新文件。备份位于扩展的本地全局存储，会保留原文档内容。

含结果、其他输出配置、旧版本或部分复杂结构的文件，请选“另存无结果副本”。此操作只写入新文件。原标签中的修改仍保留，确认副本后可还原原标签。文件名必须以 .mlx 结尾。未验证的容器、签名文档以及不受信任的工作区只提供阅读。

保存会将支持的 Markdown 转成 MATLAB 原生段落，重新打开时按段落拆块。Markdown 源码的空白、分隔符和列表序号可能规范化。表格等未支持的语法可以预览，需改写后才能保存。若控件定位失效，请撤销该次修改或解除绑定。复杂原生对象可能仅显示占位提示。

已在 Windows x64、Microsoft VS Code 和 MATLAB R2025a 桌面版测试。此为独立项目，未与 MathWorks 建立关联。
