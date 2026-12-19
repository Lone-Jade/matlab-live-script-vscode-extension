# 23 GitHub 公开前检查

项目源码采用 [MIT 许可证](../LICENSE)，目标仓库为 [Lone-Jade/matlab-live-script-vscode-extension](https://github.com/Lone-Jade/matlab-live-script-vscode-extension)。本轮仅公开经审查的 main、v0.13.0 标签及 GitHub 预览版附件。保留 npm 的 private 标志，禁止误发 npm。工作流不执行发布，不上传 MLX 样本。未安排 Marketplace 发布。

## v0.13.0 复核

- [x] MIT、独立维护声明及[来源清单](09-参考项目与许可证.md)。空白模板来自自建单行文档的空结构。原生状态采集脚本仅调用本机安装的任务类，采集结果、MATLAB 示例、引擎及程序文件不分发。
- [x] 复核当前文件、Git 历史和提交元数据。使用 GitHub noreply 提交，保留 AGENTS 中与发布者一致的别名。邮箱样式命中来自第三方声明和锁文件。六张自建截图仅保留演示内容。维护者通过仓库联系，[安全报告指南](../SECURITY.md) 要求避免在公开议题披露敏感细节。
- [x] 使用 `npm run audit:release` 扫描跟踪文件和所有本地引用可达对象。未匹配常见凭据、用户主目录及私有文件类型。规则检查不能证明不存在任何秘密。报告 private 字段指 npm 设置，publicRelease 为 false 表示检查脚本不执行发布。
- [x] 复查忽略清单、相对链接和安装包白名单。`npm run verify:vsix` 检查路径、大小写、重复项、内容一致性和摘要。VSIX 不带签名，另附 SHA-256。校验值可核对传输完整性，无法代替签名。
- [x] 锁文件登记 17 个直接依赖、12 个直接开发依赖，共 467 个非根条目。核对打包脚本生成的[38 份组件声明](../THIRD_PARTY_NOTICES.md)，包含许可文本和归属。10 个使用单独许可文本的 vsce-sign 包仅属于构建链，不随 VSIX 分发。公式资源随离线模块打包。升级 fflate 后 npm audit --omit=dev 未报告漏洞。完整审计仍有 7 项中危开发依赖告警，涉及 @vscode/vsce、cheerio、cheerio-select、css-select、css-what、glob 和 minimatch，未报告高危或严重告警。需跟踪构建工具上游升级。
- [x] 公开前核对远端仓库边界。原仓库只有 main，未发现已有标签、发布、开放议题或额外工作流。离线矩阵以只读权限拉取历史，仅归档测试摘要。切换可见性前核对最终提交的三平台结果。

## 发布核验

以 [GitHub Actions](https://github.com/Lone-Jade/matlab-live-script-vscode-extension/actions) 和[预览版附件](https://github.com/Lone-Jade/matlab-live-script-vscode-extension/releases/tag/v0.13.0) 为准。仅发布通过验收的提交。在独立目录匿名下载附件并与本地受测安装包比对。Windows 实测与跨平台离线测试的边界见[验收记录](30-v0.13验收报告.md)。macOS、Linux 原生桌面及声明的最低 VS Code 版本仍需实测。
