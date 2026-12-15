# 05 MATLAB 引擎设计

## 环境与边界

本机 MATLAB 为 R2025a 25.1.0.2943329。默认 Python 3.13 不在该版本支持范围内。计划建立独立 Conda 环境 `matlab-mlx`，使用 Python 3.11 和与 R2025a 匹配的 Engine 包。安装前核对目标解释器、架构、MATLAB 根目录及 Engine 版本。当前尚未创建环境。

[Python 兼容表](https://www.mathworks.com/support/requirements/python-compatibility.html) · [安装指南](https://www.mathworks.com/help/matlab/matlab_external/install-the-matlab-engine-for-python.html) · [Engine API](https://www.mathworks.com/help/matlab/apiref/matlab.engine.matlabengine-class.html)

## 会话与通信

扩展宿主直接启动长期 Python 子进程，使用标准输入输出的 UTF-8 单行 JSON-RPC 2.0 消息。协议流与诊断日志分开，脚本文本以参数传递。默认不开放网络端口。大图通过扩展拥有的临时目录按 ID 读取，限制路径和尺寸。

| 方法草案 | 输入 | 返回或事件 |
|---|---|---|
| connect | 解释器、MATLAB 根目录、会话模式 | 会话 ID、版本、工作目录、所有权 |
| execute | 执行 ID、文档与修订号、块或节、源码快照 | 排队、开始、文本、警告、异常、图形、结束 |
| runFile | 已保存文件路径、会话 ID | 文件运行结果，区别于运行内存文本 |
| interrupt | 执行 ID | 已取消、仍运行或会话失效 |
| getWorkspace、getVariable | 会话、变量名和请求范围 | 变量摘要、受限分页数据 |
| getFigures | 会话和执行 ID | 本次新增或更新图形的信息 |
| disconnect、shutdown | 会话 ID | 断开连接，自有会话才允许退出 MATLAB |

每个 VS Code 工作区默认一个长期自有会话，首次显式运行时按需建立。分配独立会话 ID，每个会话一次只执行一项。共享会话后续通过发现和显式选择接入。界面显示 MATLAB 版本、会话、当前目录和忙闲状态。不能假定与官方 .m 扩展共享变量。

```mermaid
stateDiagram-v2
    [*] --> Disconnected
    Disconnected --> Starting
    Starting --> Ready
    Starting --> Failed
    Ready --> Running
    Running --> Ready
    Running --> Interrupting
    Interrupting --> Ready
    Interrupting --> Running
    Running --> Failed
    Failed --> Starting
    Ready --> Disconnected
```

## 执行语义

- 代码块是编辑对象，Section 是分节范围，Region 用于历史语句结果。调度器从固定文档修订生成执行计划，保留多行表达式、循环及条件结构。不能逐行拆分。涉及局部函数和依赖文件上下文时，提示保存后使用原生文件运行。
- 区分运行内存选区、单块、当前节、全部节和已保存文件。全文按顺序运行，默认遇错停止。原生 [run](https://www.mathworks.com/help/matlab/ref/run.html) 可执行 .mlx，但不会将新输出写入文件。记录工作目录变化。
- 调用 Engine 的异步执行能力，捕获 stdout、stderr 与异常。中断请求需要独立于等待结果的流程。检查 [FutureResult.cancel](https://www.mathworks.com/help/matlab/apiref/matlab.engine.futureresult.cancel.html) 的返回值及最终任务状态。中断失败时保持忙碌提示，不提前启动下一项。
- 运行后刷新变量摘要。已完成的赋值可能在错误或中断后仍保留。会话崩溃时明确标记旧结果，重连后不自动重放脚本。
- 结果由 sessionId、executionId、documentId、revision 和 blockId 共同定位。首版按块显示控制台文本，缺乏语句级依据时不合成原生区域映射。

## 图形和数据

执行前后对照图窗标识和状态，刷新图形后以 PNG 导出新增或改变的图窗。支持多图、重复更新和已关闭图窗。仅清理扩展创建的临时资源，保留用户图窗。矩阵和表格按需分页，限制消息体积。UI 控件无法完整导出时提示使用原生窗口，详见 [导出方式对比](https://www.mathworks.com/help/matlab/creating_plots/compare-ways-to-export-save-graphics-plots-from-figures.html)。

MCP 用于独立的静态检查、受控测试和环境探测。不得在未获用户运行指示时执行打开的文档。
