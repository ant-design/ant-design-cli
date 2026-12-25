# 更新日志

## 未发布

- 补齐 antd 5.4.0 起 DatePicker 和 RangePicker 的 `dateRender` 废弃标记，`lint` 提示改用 `cellRender`。
- 修正 Calendar、DatePicker、Pagination 的历史版本对比，避免把 6.3.6 补录的废弃属性误报为新增。修正 InputNumber 配置的中文说明，并将 🌟 更新归类为新增功能。
- 修复历史版本中属性类型、默认值和子表缺失或错位的问题，补回 Descriptions 和 Tree 的中文更新记录。
- 替换快照失败时回滚已写入的文件。旧版 GitHub Release 待补发时，新版数据仍可同步。
- 修复历史 API 对比把标题版本标记和语义槽位误报为属性变更的问题。更新日志无法确定译文对应关系时保留英文。
- 修复 Alert 和 Button 全局图标配置在版本对比中误报新增的问题，排除被误识别为 API 成员的 Listy 参数形态和 Tabs 继承链接。
- 区分 Color 对象方法、全局配置与组件属性，补齐遗漏的中文 API 说明，并用已发布的 TypeScript 声明校验最新快照。
- 改进 CLI 和 MCP 的补丁版本 API 对比，区分组件与子组件属性，补充 Slider 的 `ariaDescribedByForHandle`。
- 更新日志支持中英文切换，修正性能优化的分类，保留带作用域的完整包名。
- 按对应版本重新提取历史 API 表格、示例和设计令牌。使用 Brotli 减小安装包，按需加载解析器和 MCP SDK。支持的 Node.js 版本为 `^20.19.0 || >=22.12.0`。
- 统一 `usage`、`lint` 和 `migrate` 对组件别名的识别，`lint --staged` 读取暂存区文件内容。
- `doctor` 根据已安装的 antd 声明检查 React 兼容性。更新检查增加超时限制，升级后验证实际生效的 CLI 版本。
- 同步数据时保留手写的 CLI 更新说明，创建 GitHub Release 前确认 npm 包可用。
- 修复 `migrate --apply` 遗漏子组件迁移步骤的问题，支持导入别名。修正 v3 升级时 `Form.Item`、`Button.Group` 和 `Input.Group` 的迁移提示。

### 此前版本补记

- 6.7.0 的 `usage` 和 `lint` 开始支持 `.js` 文件中的 JSX（[#241](https://github.com/ant-design/ant-design-cli/pull/241)）。
- 6.7.2 将内置 MCP SDK 从 1.30.0 升级到 1.32.0，并更新了 `fast-uri`、`ip-address`、`hono` 和 `@hono/node-server`（[版本对比](https://github.com/ant-design/ant-design-cli/compare/v6.7.1...v6.7.2)）。

## [6.7.5](https://github.com/ant-design/ant-design-cli/compare/v6.7.4...v6.7.5) (2026-12-24)

- 同步 antd 元数据 ([v6@6.7.5](https://github.com/ant-design/ant-design-cli/compare/v6.7.4...v6.7.5#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.7.4](https://github.com/ant-design/ant-design-cli/compare/v6.7.3...v6.7.4) (2026-12-14)

- 同步 antd 元数据 ([v6@6.7.4](https://github.com/ant-design/ant-design-cli/compare/v6.7.3...v6.7.4#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.7.3](https://github.com/ant-design/ant-design-cli/compare/v6.7.2...v6.7.3) (2026-12-07)

- 同步 antd 元数据 ([v6@6.7.3](https://github.com/ant-design/ant-design-cli/compare/v6.7.2...v6.7.3#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.7.2](https://github.com/ant-design/ant-design-cli/compare/v6.7.1...v6.7.2) (2026-11-23)

- 同步 antd 元数据 ([v6@6.7.2](https://github.com/ant-design/ant-design-cli/compare/v6.7.1...v6.7.2#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.7.1](https://github.com/ant-design/ant-design-cli/compare/v6.7.0...v6.7.1) (2026-11-16)

- 同步 antd 元数据 ([v6@6.7.1](https://github.com/ant-design/ant-design-cli/compare/v6.7.0...v6.7.1#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.7.0](https://github.com/ant-design/ant-design-cli/compare/v6.6.8...v6.7.0) (2026-11-04)

- 同步 antd 元数据 ([v6@6.7.0](https://github.com/ant-design/ant-design-cli/compare/v6.6.8...v6.7.0#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.6.8](https://github.com/ant-design/ant-design-cli/compare/v6.6.7...v6.6.8) (2026-10-26)

- 同步 antd 元数据 ([v6@6.6.8](https://github.com/ant-design/ant-design-cli/compare/v6.6.7...v6.6.8#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.6.7](https://github.com/ant-design/ant-design-cli/compare/v6.6.6...v6.6.7) (2026-10-20)

- 同步 antd 元数据 ([v6@6.6.7](https://github.com/ant-design/ant-design-cli/compare/v6.6.6...v6.6.7#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.6.6](https://github.com/ant-design/ant-design-cli/compare/v6.6.5...v6.6.6) (2026-10-12)

- 同步 antd 元数据 ([v6@6.6.6](https://github.com/ant-design/ant-design-cli/compare/v6.6.5...v6.6.6#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.6.5](https://github.com/ant-design/ant-design-cli/compare/v6.6.4...v6.6.5) (2026-09-20)

- 同步 antd 元数据 ([v6@6.6.5](https://github.com/ant-design/ant-design-cli/compare/v6.6.4...v6.6.5#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.6.4](https://github.com/ant-design/ant-design-cli/compare/v6.6.3...v6.6.4) (2026-09-14)

- 同步 antd 元数据 ([v6@6.6.4](https://github.com/ant-design/ant-design-cli/compare/v6.6.3...v6.6.4#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.6.3](https://github.com/ant-design/ant-design-cli/compare/v6.6.2...v6.6.3) (2026-09-07)

- 同步 antd 元数据 ([v6@6.6.3](https://github.com/ant-design/ant-design-cli/compare/v6.6.2...v6.6.3#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.6.2](https://github.com/ant-design/ant-design-cli/compare/v6.6.1...v6.6.2) (2026-08-28)

- 同步 antd 元数据 ([v6@6.6.2](https://github.com/ant-design/ant-design-cli/compare/v6.6.1...v6.6.2#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.6.1](https://github.com/ant-design/ant-design-cli/compare/v6.6.0...v6.6.1) (2026-08-17)

- 同步 antd 元数据 ([v6@6.6.1](https://github.com/ant-design/ant-design-cli/compare/v6.6.0...v6.6.1#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.6.0](https://github.com/ant-design/ant-design-cli/compare/v6.5.4...v6.6.0) (2026-08-10)

### 安全

- 升级 `@modelcontextprotocol/sdk`、`@hono/node-server`、`postcss` 和 `body-parser`，修复剩余的依赖安全告警 ([#208](https://github.com/ant-design/ant-design-cli/pull/208))

### 其他变更

- 同步 antd 元数据 ([v6@6.6.0](https://github.com/ant-design/ant-design-cli/compare/v6.5.4...v6.6.0#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.5.4](https://github.com/ant-design/ant-design-cli/compare/v6.5.3...v6.5.4) (2026-08-07)

### 其他变更

- 同步 antd 元数据 ([v6@6.5.4](https://github.com/ant-design/ant-design-cli/compare/v6.5.3...v6.5.4#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.5.3](https://github.com/ant-design/ant-design-cli/compare/v6.5.2...v6.5.3) (2026-07-31)

### 安全

- 将 `fast-uri` 从 3.1.2 升级至 3.1.4，纳入最新安全修复 ([#206](https://github.com/ant-design/ant-design-cli/pull/206))

### 其他变更

- 将 `hono` 从 4.12.26 升级至 4.12.32 ([#207](https://github.com/ant-design/ant-design-cli/pull/207))
- 同步 antd 元数据 ([v6@6.5.3](https://github.com/ant-design/ant-design-cli/compare/v6.5.2...v6.5.3#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.5.2](https://github.com/ant-design/ant-design-cli/compare/v6.5.1...v6.5.2) (2026-07-24)

### 文档

- 补充 v6.5.0 和 v6.5.1 发布说明，并对齐中英文 changelog ([#202](https://github.com/ant-design/ant-design-cli/pull/202))

### 其他变更

- 同步 antd 元数据 ([v6@6.5.2](https://github.com/ant-design/ant-design-cli/compare/v6.5.1...v6.5.2#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.5.1](https://github.com/ant-design/ant-design-cli/compare/v6.5.0...v6.5.1) (2026-07-13)

### 新功能

- 为根帮助信息新增品牌化 Banner ([#184](https://github.com/ant-design/ant-design-cli/pull/184))
- 新增 `antd lint --diff [base]` 和 `--staged`，报告跳过的文件，并覆盖 Ant Design v5 使用规则 ([#188](https://github.com/ant-design/ant-design-cli/pull/188), [#189](https://github.com/ant-design/ant-design-cli/pull/189), [#192](https://github.com/ant-design/ant-design-cli/pull/192))
- 扩展 `antd setup`，支持配置 GitHub Actions CI ([#190](https://github.com/ant-design/ant-design-cli/pull/190))

### Bug 修复

- lint 性能规则不再误报非 JavaScript 资源导入 ([#186](https://github.com/ant-design/ant-design-cli/pull/186))
- 保留历史元数据、点号语义键和预发布版本顺序，并限制元数据缓存大小 ([#194](https://github.com/ant-design/ant-design-cli/pull/194), [#195](https://github.com/ant-design/ant-design-cli/pull/195), [#198](https://github.com/ant-design/ant-design-cli/pull/198), [#199](https://github.com/ant-design/ant-design-cli/pull/199))
- 改进 changelog 提取，保留 emoji 与归属关系，不再猜测属性重命名，并校验推断出的组件名 ([#196](https://github.com/ant-design/ant-design-cli/pull/196), [#197](https://github.com/ant-design/ant-design-cli/pull/197), [#201](https://github.com/ant-design/ant-design-cli/pull/201))

### 安全

- 防止发布 tag 处理中的 shell 注入，同时保持同步命令在 Windows 上可用 ([#193](https://github.com/ant-design/ant-design-cli/pull/193))

### 其他变更

- GitHub 评论权限不可用时，包体积报告流程仍可继续 ([#187](https://github.com/ant-design/ant-design-cli/pull/187))
- 升级依赖 ([#183](https://github.com/ant-design/ant-design-cli/pull/183), [#191](https://github.com/ant-design/ant-design-cli/pull/191))
- 同步 antd 元数据 ([v6@6.5.1](https://github.com/ant-design/ant-design-cli/compare/v6.5.0...v6.5.1#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.5.0](https://github.com/ant-design/ant-design-cli/compare/v6.4.5...v6.5.0) (2026-06-27)

### 文档

- 补充 v6.4.5 发布说明 ([#181](https://github.com/ant-design/ant-design-cli/pull/181))

### 其他变更

- 同步 antd 元数据 ([v6@6.5.0](https://github.com/ant-design/ant-design-cli/compare/v6.4.5...v6.5.0#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.4.5](https://github.com/ant-design/ant-design-cli/compare/v6.4.4...v6.4.5) (2026-06-22)

### 新功能

- 新增 `antd setup` 命令，用于初始化 Ant Design 项目和相关配置 ([#165](https://github.com/ant-design/ant-design-cli/pull/165))
- `antd migrate` 现在可以扫描目录，并基于实际使用情况生成更有针对性的迁移提示词 ([#159](https://github.com/ant-design/ant-design-cli/pull/159))

### Bug 修复

- 修复同步发布流程的鉴权与恢复路径，确保缺失或失败的发布产物能被可靠检测和修复 ([#180](https://github.com/ant-design/ant-design-cli/pull/180), [#179](https://github.com/ant-design/ant-design-cli/pull/179), [#178](https://github.com/ant-design/ant-design-cli/pull/178), [#177](https://github.com/ant-design/ant-design-cli/pull/177), [#176](https://github.com/ant-design/ant-design-cli/pull/176))
- 增强同步流程，覆盖 release tag 缺失、版本索引损坏、Token 元数据过期和纯数据同步变更等场景 ([#174](https://github.com/ant-design/ant-design-cli/pull/174), [#173](https://github.com/ant-design/ant-design-cli/pull/173), [#172](https://github.com/ant-design/ant-design-cli/pull/172), [#171](https://github.com/ant-design/ant-design-cli/pull/171), [#170](https://github.com/ant-design/ant-design-cli/pull/170), [#169](https://github.com/ant-design/ant-design-cli/pull/169), [#168](https://github.com/ant-design/ant-design-cli/pull/168))
- 保持 doctor bug 检查离线执行，避免测试和普通运行触发网络请求 ([#164](https://github.com/ant-design/ant-design-cli/pull/164))
- `usage` 分析现在会统计 `antd` 子路径的默认导入 ([#163](https://github.com/ant-design/ant-design-cli/pull/163))
- 传入无效全局选项时不再输出堆栈信息 ([#162](https://github.com/ant-design/ant-design-cli/pull/162))

### 安全

- 修复 Dependabot 安全告警 ([#167](https://github.com/ant-design/ant-design-cli/pull/167))

### 其他变更

- 升级依赖 ([#175](https://github.com/ant-design/ant-design-cli/pull/175), [#160](https://github.com/ant-design/ant-design-cli/pull/160), [#157](https://github.com/ant-design/ant-design-cli/pull/157))
- 保持升级检查缓存相关测试使用安全 mock ([#161](https://github.com/ant-design/ant-design-cli/pull/161))
- 为 v6.4.4 补充中文发布说明 ([#158](https://github.com/ant-design/ant-design-cli/pull/158))
- 同步 antd 元数据 ([v6@6.4.5](https://github.com/ant-design/ant-design-cli/compare/v6.4.4...v6.4.5#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.4.4](https://github.com/ant-design/ant-design-cli/compare/v6.4.3...v6.4.4) (2026-06-12)

### 新功能

- 新增 `antd design.md` 命令，输出 antd 设计语言规范（颜色、字体、间距、圆角及设计原则），兼容 [design.md](https://github.com/google-labs-code/design.md) 格式，可被 Figma Make、Stitch 等 AI 设计工具直接使用，同时提供 `antd_design_md` MCP tool ([#147](https://github.com/ant-design/ant-design-cli/pull/147), [ant-design#57701](https://github.com/ant-design/ant-design/issues/57701))
- 新增 `antd upgrade` 命令，在终端内一键升级 CLI 到最新版本 ([#123](https://github.com/ant-design/ant-design-cli/pull/123))
- 所有命令新增 `--format markdown` 输出格式和 `--lang zh` 中文显示支持 ([#146](https://github.com/ant-design/ant-design-cli/pull/146))
- `antd info` 输出中新增所有组件通用属性（`className` / `style` / `rootClassName`）的说明 ([#139](https://github.com/ant-design/ant-design-cli/pull/139))

### Bug 修复

- 修复未安装 antd 时版本自动检测错误回退到 v5 而非最新 v6 的问题 ([#150](https://github.com/ant-design/ant-design-cli/pull/150))
- `antd mcp` 在终端中直接运行时现在会显示友好提示，不再静默挂起 ([#154](https://github.com/ant-design/ant-design-cli/pull/154))
- 修复部分组件（仅有子组件属性的组件）在 `antd info` 中无法正常显示的问题 ([#152](https://github.com/ant-design/ant-design-cli/pull/152))
- 修复 v5/v6 中部分组件的属性元数据和 Token 数据缺失或格式错误的问题 ([#138](https://github.com/ant-design/ant-design-cli/pull/138), [#132](https://github.com/ant-design/ant-design-cli/pull/132), [#122](https://github.com/ant-design/ant-design-cli/pull/122), [#125](https://github.com/ant-design/ant-design-cli/pull/125))
- 修复 Markdown 表格输出中特殊字符转义不正确的问题 ([#136](https://github.com/ant-design/ant-design-cli/pull/136))
- 修复传入无效的 `--format` 或 `--lang` 值时被静默忽略而未报错的问题 ([#141](https://github.com/ant-design/ant-design-cli/pull/141))
- 修复版本解析、`antd upgrade` 版本比较和 `antd semantic --lang zh` 崩溃等问题 ([#127](https://github.com/ant-design/ant-design-cli/pull/127))

### 安全

- 修复构建脚本中潜在的命令注入风险 ([#137](https://github.com/ant-design/ant-design-cli/pull/137), [#134](https://github.com/ant-design/ant-design-cli/pull/134))
- 升级 `qs` 至 6.15.2，修复 CVE-2026-8723 安全漏洞 ([#121](https://github.com/ant-design/ant-design-cli/pull/121))

### 其他变更

- 排除 skills 的 node_modules，减小包体积 ([#144](https://github.com/ant-design/ant-design-cli/pull/144))
- 新增 Codex 及 OpenAI Agents 支持 ([#151](https://github.com/ant-design/ant-design-cli/pull/151))
- 提升数据同步流程的稳定性 ([#155](https://github.com/ant-design/ant-design-cli/pull/155), [#156](https://github.com/ant-design/ant-design-cli/pull/156), [#135](https://github.com/ant-design/ant-design-cli/pull/135), [#133](https://github.com/ant-design/ant-design-cli/pull/133))
- 升级依赖 ([#149](https://github.com/ant-design/ant-design-cli/pull/149), [#148](https://github.com/ant-design/ant-design-cli/pull/148), [#130](https://github.com/ant-design/ant-design-cli/pull/130), [#119](https://github.com/ant-design/ant-design-cli/pull/119), [#117](https://github.com/ant-design/ant-design-cli/pull/117))
- 同步 antd 元数据至 v6.4.4 ([diff](https://github.com/ant-design/ant-design-cli/compare/v6.4.3...v6.4.4#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.4.3](https://github.com/ant-design/ant-design-cli/compare/v6.4.2...v6.4.3) (2026-05-18)

### Bug 修复

- 修复异步 `postAction` 钩子未被正确等待的问题 — 使用 `parseAsync()` 替代同步 `parse()` ([#113](https://github.com/ant-design/ant-design-cli/pull/113))
- 修复 semver OR 范围（`||`）在 peerDependency 检查中的误报以及 `^0.x` 次版本锁定行为不正确的问题，改用 `semver` 包替换手写解析 ([#109](https://github.com/ant-design/ant-design-cli/pull/109))
- 修复表格输出中 CJK 字符宽度导致的列对齐问题（如 `antd list --lang zh`），使用 `string-width` 处理 ([#109](https://github.com/ant-design/ant-design-cli/pull/109))
- 修复 `compare()` 对 null/undefined 输入返回错误结果的问题 ([#111](https://github.com/ant-design/ant-design-cli/pull/111))

### 其他变更

- 使用 `fast-levenshtein` 和 `fast-glob` 包替换手写的 Levenshtein 距离计算和递归目录遍历 ([#109](https://github.com/ant-design/ant-design-cli/pull/109))
- 提取公共 `fetchWithTimeout` 和 `fetchFirstJson` 辅助函数，消除重复的 HTTP 请求模式 ([#109](https://github.com/ant-design/ant-design-cli/pull/109))
- 同步内置的 antd CLI Skill 文件至当前命令集 ([#114](https://github.com/ant-design/ant-design-cli/pull/114))
- 清理 7 个过时的 v6 快照并防止再次积累，包体积减少约 4.3 MB（29.6 MB → 25.3 MB） ([#107](https://github.com/ant-design/ant-design-cli/pull/107))
- 将 e2e 测试改为进程内执行以提升性能 ([#112](https://github.com/ant-design/ant-design-cli/pull/112))
- 测试覆盖率达到 100% 的行、语句和函数覆盖 ([#115](https://github.com/ant-design/ant-design-cli/pull/115), [#116](https://github.com/ant-design/ant-design-cli/pull/116))
- 同步 antd 元数据 ([v6@6.4.3](https://github.com/ant-design/ant-design-cli/compare/v6.4.2...v6.4.3#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.4.2](https://github.com/ant-design/ant-design-cli/compare/v6.4.1...v6.4.2) (2026-05-14)

- 同步 antd 元数据 ([v6@6.4.2](https://github.com/ant-design/ant-design-cli/compare/v6.4.1...v6.4.2#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.4.1](https://github.com/ant-design/ant-design-cli/compare/v6.4.0...v6.4.1) (2026-05-14)

- 同步 antd 元数据 ([v6@6.4.1](https://github.com/ant-design/ant-design-cli/compare/v6.4.0...v6.4.1#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.4.0](https://github.com/ant-design/ant-design-cli/compare/v6.3.7...v6.4.0) (2026-05-14)

### 新功能

- `doctor` 命令新增已知 Bug 检查，会检测当前安装的 antd 版本是否存在已知问题并显示相关 Issue 链接 ([#89](https://github.com/ant-design/ant-design-cli/pull/89))

### Bug 修复

- 修复 `Checkbox.Group`/`Radio.Group` 内 lint 误报 — `Checkbox.Group` 内的 `value` 属性和 `Radio.Group` 内的 `optionType` 属性不再被错误警告 ([#93](https://github.com/ant-design/ant-design-cli/pull/93), closes [#91](https://github.com/ant-design/ant-design-cli/issues/91))
- 修复 lint 性能规则误判 locale 默认导入（如 `import enUS from 'antd/locale/en_US'`）为通配符导入，并改进建议信息使用实际组件名而非固定显示 `Button` ([#104](https://github.com/ant-design/ant-design-cli/pull/104), closes [#99](https://github.com/ant-design/ant-design-cli/issues/99), [#101](https://github.com/ant-design/ant-design-cli/issues/101))

### 其他变更

- 重构更新检查逻辑，并发查询多个来源以加快版本检测 ([#89](https://github.com/ant-design/ant-design-cli/pull/89))
- 同步 antd 元数据 ([v6@6.4.0](https://github.com/ant-design/ant-design-cli/compare/v6.3.7...v6.4.0#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))
- 配置 Dependabot 分组更新及 npm 生态系统 ([#102](https://github.com/ant-design/ant-design-cli/pull/102))
- 升级依赖并修复安全告警 ([#103](https://github.com/ant-design/ant-design-cli/pull/103), [#105](https://github.com/ant-design/ant-design-cli/pull/105))


## [6.3.7](https://github.com/ant-design/ant-design-cli/compare/v6.3.6...v6.3.7) (2026-04-27)

- 同步 antd 元数据 ([v4@4.24.16](https://github.com/ant-design/ant-design-cli/compare/v6.3.6...v6.3.7#diff-0f73f4b6da46cd62e857a1f41ea51e697389f2c62a0775fcfc545edd653c5e2c), [v5@5.29.3](https://github.com/ant-design/ant-design-cli/compare/v6.3.6...v6.3.7#diff-6b390e384eeea7f593730f71f071bf947ec0fac7a19f6d32b91e13191b177a58), [v6@6.3.7](https://github.com/ant-design/ant-design-cli/compare/v6.3.6...v6.3.7#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))


## [6.3.6](https://github.com/ant-design/ant-design-cli/compare/v6.3.5...v6.3.6) (2026-04-17)

### 新功能

- 新增 antd v3 支持 — `antd list`、`antd info`、`antd doc`、`antd demo`、`antd migrate 3 4` 现可用于 v3 项目 ([#77](https://github.com/ant-design/ant-design-cli/pull/77))
- `antd lint` 新增 `--antd-alias` 参数，支持识别二次封装的 import 来源 ([#81](https://github.com/ant-design/ant-design-cli/pull/81))
- `antd env` 增强为完整的环境信息输出 ([#75](https://github.com/ant-design/ant-design-cli/pull/75))
- MCP 工具新增 annotations，改善 IDE 集成体验 ([#79](https://github.com/ant-design/ant-design-cli/pull/79))

### Bug 修复

- 修复 `antd token` 在无组件 token 时输出纯文本而非有效 JSON 的问题 ([#80](https://github.com/ant-design/ant-design-cli/pull/80))
- 修复同步工作流无法检测 antd 新版本的问题 ([#83](https://github.com/ant-design/ant-design-cli/pull/83))
- 修复 AI 助手主动建议提交 Bug 报告的问题；Bug 报告改为仅用户主动触发，新增 `ANTD_NO_AUTO_REPORT=1` 环境变量可完全关闭提示 ([#85](https://github.com/ant-design/ant-design-cli/pull/85), closes [#82](https://github.com/ant-design/ant-design-cli/issues/82))

### 其他变更

- 同步 antd 元数据 ([v6@6.3.6](https://github.com/ant-design/ant-design-cli/compare/v6.3.5...v6.3.6#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))
- 最低 Node.js 版本要求提升至 20（Commander v14 兼容性） ([#76](https://github.com/ant-design/ant-design-cli/pull/76))


## 6.3.5

### 新功能

- 新增 `antd env` 命令 — 输出完整的环境快照，包括 Node.js、操作系统、浏览器、antd 版本、包管理器和构建工具，方便提交 Bug 报告或为 AI Agent 提供上下文

### Bug 修复

- 修复 `antd lint` 报告的行号始终为 0 的问题 ([#65](https://github.com/ant-design/ant-design-cli/pull/65))

### 其他变更

- 同步 antd 元数据 ([v6@6.3.5](https://github.com/ant-design/ant-design-cli/compare/v6.3.5-beta.0...v6.3.5#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))
- 将所有依赖打包进 dist，安装后 `node_modules` 中不再出现 180+ 个传递依赖 ([#64](https://github.com/ant-design/ant-design-cli/pull/64))

## [6.3.5-beta.0](https://github.com/ant-design/ant-design-cli/compare/v6.3.4...v6.3.5-beta.0) (2026-03-25)

### 新功能

- 新增 `antd mcp` 命令 — 提供 7 个工具和 2 个提示词的 MCP 服务器，支持 IDE 集成 (#38)

### Bug 修复

- 修复使用 `-V` 时不触发更新检查的问题 (#42)
- 重写 lint 规则，基于 oxc-parser AST 分析 (#40)
- 修复废弃属性规则对无关组件的误报 (#36)

### 其他变更

- 重构：从 7 个命令模块中提取核心函数 (#38)
- 将 JSON 数据保留在 git 中，通过 .npmignore 排除 (#41)
- CI：新增 npm 包体积检测和 badge (#39)
- 更新 Skill 文件，指导 Code Agent 在出现更新提示时自动更新 CLI (#42)

## [6.3.4](https://github.com/ant-design/ant-design-cli/compare/v6.3.3...v6.3.4) (2026-03-24)

### Bug 修复

- 修复 info 命令输出缺少 nameZh 和 since 字段的问题 (#5)
- 修复 token 命令 globalTokens 缺少 name 字段的问题 (#10)

### 其他变更

- 同步 antd 元数据 ([v4@4.24.16](https://github.com/ant-design/ant-design-cli/compare/v6.3.3...v6.3.4#diff-0f73f4b6da46cd62e857a1f41ea51e697389f2c62a0775fcfc545edd653c5e2c), [v5@5.29.3](https://github.com/ant-design/ant-design-cli/compare/v6.3.3...v6.3.4#diff-6b390e384eeea7f593730f71f071bf947ec0fac7a19f6d32b91e13191b177a58), [v6@6.3.4](https://github.com/ant-design/ant-design-cli/compare/v6.3.3...v6.3.4#diff-ebaa5874f72b5c0a62edf9d98d6ae55fffc16dc881ade7a697e589c8614c7436))
- CI：切换到 GitHub Actions OIDC 发布 (#7)
- CI：迁移到 semantic-release 自动版本管理 (#14)
- 简化同步工作流 (#11)
- 移除未使用的 sample-data 目录 (#12)


## 6.3.3 (2026-03-24)

`@ant-design/cli` 首个版本发布。面向 AI 编程助手（Claude Code、Cursor、Copilot 等）的 Ant Design 命令行工具，支持组件知识查询与项目分析，提供结构化输出。

### 📚 知识查询

- **`antd list`** — 列出所有 antd 组件，展示双语名称、描述和分类
- **`antd info <Component>`** — 查询组件 API，包括 Props、类型、默认值；`--detail` 获取完整文档、方法和 FAQ
- **`antd doc <Component>`** — 输出完整的组件 API 文档（Markdown 格式）
- **`antd demo <Component> [name]`** — 获取组件示例源码，可直接运行
- **`antd token [component]`** — 查询全局和组件级 Design Token（v5+）
- **`antd semantic <Component>`** — 展示组件 `classNames` 和 `styles` 语义化定制结构
- **`antd changelog [v1] [v2] [component]`** — 查看更新日志或对比跨版本 API 差异

### 🔍 项目分析

- **`antd doctor`** — 诊断项目配置问题（React 兼容性、重复安装、主题配置、SSR 等 10 项检查）
- **`antd usage [dir]`** — 扫描项目文件，统计组件使用情况、子组件分布和非组件导出
- **`antd lint [file/dir]`** — 检查 antd 使用最佳实践（废弃 API、无障碍、性能、编码规范）
- **`antd migrate <from> <to>`** — 版本迁移指南，包含破坏性变更、代码示例和自动修复支持

### 🐛 问题反馈

- **`antd bug`** — 向 ant-design/ant-design 报告 Bug，自动收集环境信息
- **`antd bug-cli`** — 向 ant-design/ant-design-cli 报告 Bug

### ✨ 亮点

- 🧩 14 条命令，覆盖知识查询、项目分析和问题反馈
- 📦 内置 antd v4 / v5 / v6 全版本元数据，完全离线运行
- 🎯 按小版本快照存储，精确匹配任意 antd 版本的 API 数据
- 🔄 自动检测项目 antd 版本（`node_modules` → `package.json` → 回退默认）
- 🤖 所有命令支持 `--format json|text|markdown` 和 `--lang en|zh` 双语输出
- 🔮 基于 Levenshtein 距离的模糊匹配，输入错误时提供「你是不是想找？」建议
- 🔀 跨大版本 API 对比，支持智能重命名检测
- 🔗 内置 Skill 文件，一键集成到各类 Code Agent
- 🛡️ 标准错误格式，包含错误码和可操作的修复建议
