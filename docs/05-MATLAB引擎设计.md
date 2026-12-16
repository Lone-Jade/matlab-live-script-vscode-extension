# 05 MATLAB 引擎设计

## 环境与边界

当前实测组合为 R2025a 25.1.0.2943329、独立 Conda 环境 matlab-mlx、64 位 Python 3.11.18 和 matlabengine 25.1。系统 Python 未修改。安装与配置见 [运行指南](../resources/README.md)。

[Python 兼容表](https://www.mathworks.com/support/requirements/python-compatibility.html) · [安装指南](https://www.mathworks.com/help/matlab/matlab_external/install-the-matlab-engine-for-python.html) · [Engine API](https://www.mathworks.com/help/matlab/apiref/matlab.engine.matlabengine-class.html)

## 会话与通信

扩展宿主直接启动长期 Python 子进程，使用标准输入输出的 UTF-8 单行 JSON-RPC 2.0 消息。协议流与诊断日志分开，脚本文本以参数传递。扩展不监听网络端口。每份本地受信任文档对应一个 Runtime，首次显式运行或 Start MATLAB 时才创建 PythonBridge。解释器以隔离模式和 UTF-8 启动，使用绝对路径调用随包脚本。配置项只接受机器级设置。

| 方法 | 输入 | 输出 |
|---|---|---|
| connect | 安装根目录、初始工作目录 | MATLAB 版本及当前目录 |
| execute | 执行 ID、单块源码快照 | 完成、失败或取消，标准输出、错误流和异常 |
| interrupt | 执行 ID | 取消请求是否被接受 |
| getWorkspace | 无 | 变量摘要与总数 |
| getCurrentDirectory、setCurrentDirectory | 无或新路径 | 实际当前目录 |
| getStatus | 无 | 是否已连接 |
| disconnect、shutdown | 无 | 退出自有会话，shutdown 同时结束子进程 |

文档分屏共用会话。不同文档独立启动 MATLAB，互不共享变量，不附加外部进程。所属工作区根目录作为初始目录，外部文件使用所在目录。执行后保留 cd 结果，重置目录不影响变量。关闭最后一个标签释放会话。活动编辑器变化时按 URI 切换侧栏。

```mermaid
stateDiagram-v2
    [*] --> NotStarted
    NotStarted --> Starting
    Disconnected --> Starting
    Starting --> Ready
    Starting --> Error
    Ready --> Running
    Running --> Ready
    Running --> Stopping
    Stopping --> Ready
    Stopping --> Running
    Running --> Error
    Error --> Starting
    Ready --> Disconnected
```

## 执行语义

- 代码块是编辑对象，Section 是分节范围，Region 用于历史语句结果。调度器从固定文档修订生成执行计划，保留多行表达式、循环及条件结构。不能逐行拆分。涉及局部函数和依赖文件上下文时，提示保存后使用原生文件运行。
- 当前只支持单块、当前节和全部。快照按块串行执行，遇错即停。执行中编辑使结果过期，未运行块停止。运行不写回文件。
- 调用 Engine 的异步执行能力，捕获 stdout、stderr 与异常。中断请求需要独立于等待结果的流程。检查 [FutureResult.cancel](https://www.mathworks.com/help/matlab/apiref/matlab.engine.futureresult.cancel.html) 的返回值及最终任务状态。中断失败时保持忙碌提示，不提前启动下一项。
- 运行后刷新变量摘要。已完成的赋值可能在错误或中断后仍保留。会话崩溃时明确标记旧结果，重连后不自动重放脚本。
- 调度器绑定文档、会话代次、文档修订、执行 ID 和块 ID。Webview 只传运行范围与块标识，由宿主读取代码。输出按块展示，旧结果标记过期。

## 图形和数据（v0.4）

执行前后对照图窗标识和状态，刷新图形后以 PNG 导出新增或改变的图窗。支持多图、重复更新和已关闭图窗。仅清理扩展创建的临时资源，保留用户图窗。矩阵和表格按需分页，限制消息体积。UI 控件无法完整导出时提示使用原生窗口，详见 [导出方式对比](https://www.mathworks.com/help/matlab/creating_plots/compare-ways-to-export-save-graphics-plots-from-figures.html)。

每个桥接进程持有自己的临时目录和图窗标识。mlxbridge.figures 以图形句柄区分同号重建的窗口，默认 150 DPI 导出，优先 exportgraphics，失败后用 print。Python 对比 PNG 关键图像块，忽略时间等附加信息。快照按文件 ID 传入扩展，验证尺寸后移到内存并删除临时文件。编辑器只在图形接近视口时请求内容。关闭图窗后保留已捕获的图片。历史结果继续走原有 MLX 通道。

Runtime.page 只允许当前工作区列出的变量。Python 按 whos 校验名称和类型，mlxbridge.page 在函数局部作用域切片和格式化，最多 100 行、20 列。数据页绑定原文档会话，后续执行使页面过期，迟到的分页响应会被丢弃。会话结束后不把旧页连接到新的进程。

MCP 用于独立的静态检查、受控测试和环境探测。不得在未获用户运行指示时执行打开的文档。
