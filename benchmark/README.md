# 本地性能测试

使用 Node 24、已安装的 Microsoft VS Code 和根目录对应版本的 VSIX。设置 VSCODE_EXECUTABLE 或使用未跟踪的 .local/test-paths.json。运行 `npm run benchmark -- 0.8.0 10` 和 `npm run benchmark -- 0.9.0 10`。不要同时运行其他桌面测试。仅使用可信的本地构建。测试使用独立开发宿主和新配置，不安装到个人目录。

每轮新建 VS Code 配置，在同一宿主按顺序打开五种文档，每个文件首次打开。第一轮另做 15 次开关和 30 次输入。自动生成的 .m 文件和压缩包留在 .vscode-test 下。原始数据在 test-results/bench-*.json。使用 `node benchmark/compare.mjs <旧报告> <新报告>` 核对哈希并生成表格与图表。图表按行独立缩放。

激活用驱动调用 activate 到 Promise 完成的耗时。首屏包括发送打开命令、寻找首个代码编辑器和两次动画帧。输入从按键捕获到下一次动画帧，补全到候选 DOM 出现。滚动用 32 帧等距跳转，超过 25 ms 算慢帧。内存为首屏与滚动后两次 VS Code 进程树工作集之和的较大值，并记录与打开第一个文档前的差值。该采样可能错过瞬时峰值。关闭后读数包含宿主缓存，不能单独证明没有泄漏。

在版本和轮数后追加 `--startup` 可仅测首个小文档和 20 次开关，单独复核冷激活及工作集。
例如先后执行 `npm run benchmark -- 0.10.0 10 --startup` 与 `npm run benchmark -- 0.9.0 10 --startup`，将两个 JSON 按旧版、新版顺序传给 `node benchmark/compare.mjs`。输出表格包含中位数与 P95，图表保存在 `test-results/startup.svg`。图中 open 与 activation 单位为毫秒，editors 表示实例数，memory 与 heapMiB 单位为 MiB。cycle 来自首轮宿主的后续 19 次开关。
使用 `npm run benchmark -- 0.9.0 1 --collect` 让测试专用驱动在 20 次关闭后各回收一次本宿主堆，记录保留量。该模式会改变耗时与工作集，不能混入主对照。

使用 `npm run benchmark -- 0.9.0 1 --index` 验证 5000 个文件中的 probe4999 候选和 F12。首次等待含重试，预热后从 Ctrl+Space 的空格键事件到候选 DOM 变化计时 30 次。
