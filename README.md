# MATLAB Live Script for VS Code

Edit visually or in Markdown, embed images and tables, search across blocks, and preview a workspace rename with grouped undo.

Save validated R2024b and R2025a files with eligible history. Use Convert for a separate copy in the other release.

[简体中文](README.zh-CN.md) · [Editor guide in Chinese](resources/README.md) · [Performance results](docs/21-性能优化与基准测试.md)

**v0.13.0 · preview** — Select MATLAB per document in the Runtime sidebar. Sessions start one at a time and can compute in parallel.

Open a binary MATLAB Live Script, edit code alongside Markdown and equations, and run selected blocks in a dedicated MATLAB session. **v0.9.0** loads large documents by viewport. Reading, editing, basic diagnostics and completion work offline without MATLAB or Python.

![A damped response plotted in the English dark editor](docs/images/en-dark.png)

This independently maintained desktop extension handles `.mlx` files. Existing text editors and the [MathWorks MATLAB extension](https://github.com/mathworks/MATLAB-extension-for-vscode) continue to handle ordinary `.m` files. This project is unaffiliated with MathWorks.

## v0.13.0 preview

Scripts and local functions can share a block. Run a caller without running other blocks’ script statements. Nested helpers, recursion, argument validation and multiple outputs are supported for complete definitions.

![Smooth Data task in the dark theme](docs/images/tasks-013-en.png)

Edit a recognized **existing** Smooth Data, Normalize Data, Find and Remove Trends, or Clean Missing Data task. Select an input vector or one numeric column in an ordinary table. Review the generated MATLAB statement and click Run. Standalone time vectors stay unchanged when rows are removed. Use the returned mask to align related data.

The first supported layouts use manual execution, standard output names and no embedded plot options. These include moving mean/median, z-score, range and centering, linear or quadratic trends, and missing-value detection, linear filling and deletion. Unrecognized settings remain protected. Review the prompt before running just the steps before an unsupported task. Configuration changes without verified in-place saving require a separate copy. Keep your source file.

## Install

Download the unsigned VSIX and its SHA-256 checksum from the [v0.13.0 pre-release](https://github.com/Lone-Jade/matlab-live-script-vscode-extension/releases/tag/v0.13.0). Check the digest before installing and try the preview on a copy of your document. [Validation notes](docs/30-v0.13验收报告.md)

1. Use Microsoft VS Code 1.96 or later. To build from source, use Node.js 24, run `npm ci`, then `npm run package`.
2. In Extensions, choose **… → Install from VSIX** and select `matlab-live-script-0.13.0.vsix`. There is no Marketplace release.
3. Open a local Live Script or run **MATLAB Live Script: New Blank MLX** from the Command Palette. If VS Code displays a binary-file warning on cold start, wait for the window to finish loading and reopen the file with **MATLAB Live Script Editor**.
4. Click a paragraph for visual editing. Switch to Markdown for inline and display math. Insert, move, duplicate and remove blocks. Adjust a slider, dropdown, checkbox or input field. Control-triggered execution is opt-in each time the document opens.

The interface follows VS Code's English or Simplified Chinese locale. Other languages fall back to English. Content and MATLAB messages retain their original language.

## Edit and refactor

![Search across a Live Script with an equation and an embedded image](docs/images/authoring-012-en.png)

Click a paragraph to edit it visually. Choose **Markdown** for links and equations. Keep native object markers in order. Complex native layouts stay protected. Insert, paste or drop PNG and JPEG images as separate blocks after the selection. Each image is limited to 6 MiB and 16 megapixels. Removing a block can leave unreferenced media in the original package. Simple tables support text cells and adding or removing the last row or column.

Use **Outline & search** or Ctrl+F to search code and prose, including collapsed and offscreen blocks. Matches are case-sensitive. Regex searches skip zero-width matches and replacements are literal. A timeout or more than 5,000 matches disables replacement. Review the preview before replacing. Protected blocks, controls and tables are skipped. Undo restores the batch. Indentation and parameter hints cover common syntax and a subset of built-ins.

From the Command Palette use **MATLAB Live Script: Preview Workspace References** or **Rename Workspace Symbol**. Enter the identifier and choose its definition. Review the changes, save affected dirty files when prompted, then approve the final preview. Scanning covers trusted local workspaces and excludes `.git`, `node_modules` and `.vscode-test`. Ambiguous or incomplete scans are preview-only. Check indirect calls, shadowing and external consumers separately.

**Undo Workspace Rename** restores the saved versions of all affected files for the latest operation in this window. Subsequent edits block undo. **Show Rename Backups** locates the manifest and original bytes for manual recovery after an interruption. These are private copies in extension global storage and may contain paths and source code.

See the [save compatibility notes](docs/28-v0.11验收报告.md) and [editor validation](docs/29-v0.12验收报告.md) in Chinese.

## Connect MATLAB

On the first run, a single matched installation is selected automatically. With multiple matches, choose the one to remember. Set `matlabLiveScript.defaultRelease` to override the remembered choice. The sidebar's **Select version** affects only the active document and its split views. Switching an active session clears its workspace, invalidates earlier results and disables automatic execution.

Use `matlabLiveScript.interpreters` for absolute paths to additional Python interpreters and `matlabLiveScript.roots` for nonstandard MATLAB installations. Configure a separate matching Engine for each release. Native result copies require matching document and session releases (R2024b or R2025a).

Use a trusted workspace. Review code before running it. For the tested configuration, create a dedicated 64-bit Python 3.11 environment with MATLAB Engine for Python matching your licensed MATLAB R2025a installation. The extension looks for the `matlab-mlx` Conda environment and Python on PATH. To override detection, set `matlabLiveScript.pythonPath` to the absolute interpreter path and `matlabLiveScript.matlabRoot` to the installation root in your user settings. Run **MATLAB Live Script: Check Engine Environment** for a redacted version report.

Use the MATLAB status bar to start or stop a session, inspect variables and reset the working directory. The first run starts MATLAB on demand in the workspace root. Later runs keep directory changes. Split views share one session. Closing the last tab ends that document's private session. Running several documents requires sufficient memory and MATLAB licenses.

| Shortcut | Action |
|---|---|
| Ctrl+Space | Suggest functions, variables and snippets |
| F12 or Ctrl+click | Go to a definition, including indexed workspace functions |
| Ctrl+Enter / Shift+Enter | Run this block / run and advance |
| Ctrl+Shift+Enter / Ctrl+Alt+Enter | Run the section / all blocks |
| Ctrl+S | Save a verified editable document |

Inspect text, warnings, errors and static figures inline. Open a matrix or table from Workspace for read-only paging and copying. Connected idle sessions can run deeper checks using a temporary private copy of unsaved source.

## Compatibility and limits

| Platform | Verification |
|---|---|
| Windows x64 desktop | Isolated installation, offline editor and [R2024b and R2025a Engine tests](docs/25-双版本运行测试.md) with explicit paths |
| Linux x64 | Offline tests and packaging in WSL Ubuntu 24.04 |
| macOS Apple Silicon | CI configuration and path tests only. Native validation pending |
| Remote SSH / WSL extension host / browser | Full execution unsupported or unverified |

- Only trusted local documents are editable. Direct save is limited to validated R2024b/R2025a layouts with supported history or no results. Keep backups. Use a clean copy for protected output layouts. Unknown structures may be read-only.
- **Save Copy with Results** creates a new file of the same release. Review exclusions first. Current text, labeled warnings and failures precede static figures within each block. Historical and stale output is excluded. Individual statement ordering is unavailable.
- Close each function with `end`. Keep a complete function in a single block, with its opening and closing statements on separate lines. Running a caller includes the document's current definitions. For these scripts the bridge uses a private temporary .m file per block. Keep control flow within a single code block. Unmounted content may be absent from browser text search. Fast scrolling briefly shows plain code previews.
- See [platform details](docs/22-跨平台兼容性.md) and [v0.10 acceptance notes](docs/26-v0.10验收报告.md) for evidence and remaining gaps.

## Develop and verify

Run `npm ci` and press F5 to debug. `npm run ci` runs offline unit and platform checks, type checking, packaging, VSIX verification and local history review. For Windows desktop tests, set `VSCODE_EXECUTABLE` and provide the v0.11.0, v0.12.0 and v0.13.0 VSIX files at the repository root. Run `npm run test:installed` for offline checks. Follow the [dual-version setup](docs/26-v0.10验收报告.md) before adding `-- --versions` to test switching. The full `-- --engine` suite requires the Chinese language pack, `MATLAB_ROOT`, demo files and Engine. See [benchmarks](benchmark/README.md), [contribution notes](CONTRIBUTING.md) and [security guidance](SECURITY.md).

Next steps include native macOS and Linux testing, more MLX round trips and evaluating Marketplace distribution before v1.0. See the [roadmap](docs/03-分阶段开发计划.md) and [release checklist](docs/23-GitHub公开检查清单.md).

## License

The extension is available under the [MIT License](LICENSE). Bundled dependencies retain their [third-party licenses](THIRD_PARTY_NOTICES.md). Running MATLAB code requires a separate MATLAB installation and license.
