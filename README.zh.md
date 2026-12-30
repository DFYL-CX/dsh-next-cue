# 下一招 · dsh-next-cue

[![npm version](https://img.shields.io/npm/v/dsh-next-cue.svg)](https://www.npmjs.com/package/dsh-next-cue)
[![npm downloads](https://img.shields.io/npm/dm/dsh-next-cue.svg)](https://www.npmjs.com/package/dsh-next-cue)
[![Test](https://github.com/DFYL-CX/dsh-next-cue/actions/workflows/ci.yml/badge.svg)](https://github.com/DFYL-CX/dsh-next-cue/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[English](README.md) | 中文

**帮你写好下一条指令，而不是替你发送。**「下一招」是 DeepSeek Harness 的下一步建议插件：一轮工作结束后，空输入框内以灰色预览显示一条结合上下文的建议，按 **Tab** 采纳为可编辑草稿，绝不自动发送，回车仍归输入框本身。

<p align="center">
  <img src="docs/preview.zh.png" width="640" alt="空输入框中的灰色建议，按 Tab 采纳为可编辑草稿">
</p>

## 它和"普通补全"的区别

普通输入建议只看对话文本，猜出来的往往是"要不要我继续优化一下？"这类正确的废话。「下一招」**先读工程状态，再决定建议什么**：

| 你刚做完的事 | 它建议的下一步 |
|---|---|
| 计划里还有未完成项 | 提示剩余几项，建议继续当前进行中的那项 |
| 改完代码，还没验证 | 提醒先跑相关回归测试 |
| 测试通过，改动未提交 | 先列出本次相关文件清单，等你确认再提交 |
| 已提交未推送 | 核对待推送提交和目标分支，确认后再推 |

建议内容取自真实证据——本轮待办快照、编辑与测试回执、只读 Git 状态——而不是模型的想象。**它只给建议，不会替你提交、切分支或推送。**

## 核心特性

- **按证据给建议**：待办、测试回执、Git 状态三路信号驱动；验证失败建议修复重跑，测完又改提醒重新验证，工作目录不符不冒领别人的结果。
- **方案落地**：你明确选中的方案（或本轮明确推荐的方案）会被展开成具体实施指令，保留测试要求；没选过的方案绝不擅自实施。
- **提交前确认**：准备提交时先建议列出本次变更文件清单、排除无关改动，目标分支只取你明确指定的那个。
- **不漏提示**：有草稿、引用、附件、输入法组合或补全弹层时建议先备好但不显示，清空后原样恢复，不重复请求；权限、接管等宿主阻塞解除后自动补拉。
- **Tab 采纳，两步发送**：灰色预览与编辑器真实值完全隔离；Tab（或右方向键、点击徽章）只填草稿，光标置末尾，发送永远由你按原来的方式完成。
- **克制用模型**：规则命中时零模型调用；证据不足才发起一次有界后台请求，只带近期对话摘要，不发送完整历史与原始工具日志，不写会话记录。
- **多会话隔离**：建议按会话缓存，切换会话不串台；后台完成的回合切回来时自动补拉。
- **可视化配置**：插件页卡片可切换"跟随会话模型"或固定轻量模型，可调超时与输入输出限额；中英日西法德俄葡 8 种界面语言。

## 安装

### 方式一：dsh plugin 命令行（推荐）

```sh
# 安装并启用（桌面版把 web 换成你的 profile 名，如 desktop）
dsh plugin --profile web add dsh-next-cue
dsh plugin --profile web enable dsh-next-cue

# 随时停用 / 彻底移除
dsh plugin --profile web disable dsh-next-cue
dsh plugin --profile web remove dsh-next-cue
```

### 方式二：插件页图形界面

1. 打开左侧 **插件** 页，点击 **添加插件**。
2. 填入 `dsh-next-cue` 安装（已发布到 npm）。
3. 用 **下一招** 开关随时启停；停用后立即注销界面、停止所有后台请求，不影响输入与按键。

### 方式三：从源码

```sh
npm run build && npm test && npm pack
```

在 **添加插件** 中填入生成的 `dsh-next-cue-0.2.2.tgz` 绝对路径。若启用了同类建议插件，先停用一个，避免灰字重叠。

## 键盘与交互行为

| 当前状态 | 操作 | 行为 |
| --- | --- | --- |
| 预览可见 + 输入框聚焦 | `Tab` / `→` | 建议填入可编辑草稿，光标在末尾，**不发送** |
| 预览可见（鼠标/触屏） | 点击 `Tab` 徽章 | 填入草稿并聚焦输入框，**不发送** |
| 预览可见 + 焦点在输入框外 | `Tab` | 保持浏览器原生焦点切换，不拦截 |
| `/`、`@` 补全菜单打开，或 `Shift+Tab` | `Tab` | 预览隐藏，按键完全交给补全面板 |
| 正在输入 / 引用 / 附件 / 输入法组合 | 任意编辑 | 预览暂时隐藏；清空后同一条建议恢复，不重新请求 |
| 任意时刻 | `Enter` | 永远归输入框处理，插件不碰回车 |

## 配置

插件页 **下一招 → 设置** 卡片可视化配置：跟随当前会话模型（默认），或固定一个轻量模型；高级参数可调三项限额。也可在 profile 的 `cordis.patch.yml` 中配置 `next-cue`：

```yaml
- insert:
    - id: next-cue
      name: 'dsh-next-cue'
      config:
        maxInputBytes: 12000
        maxOutputTokens: 4096
        timeoutMs: 30000
        # 可选：固定生成建议的模型路由（默认跟随当前会话模型）
        # provider: deepseek
        # model: deepseek-chat
```

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `maxInputBytes` | `12000` | 传给建议请求的近期回合摘要最大 UTF-8 字节数 |
| `maxOutputTokens` | `4096` | 单次建议生成的输出上限（兼容不可关闭思考的推理模型） |
| `timeoutMs` | `30000` | 单次后台建议请求的超时（毫秒，上限 300000） |
| `provider` / `model` | 跟随会话模型 | 成对配置；固定后所有建议走该路由 |

## 工作原理与隐私

- **Host 端**（`index.js`、`src/host.js`、`src/context.js`、`src/stage.js`、`src/intent.js`）——注册 `/api/next-cue/suggest` 与 `/api/next-cue/config` 两个同源鉴权路由；校验会话空闲后提取有界上下文，规则优先出建议，必要时单飞调用一次无工具模型请求；回合推进、会话销毁时中止在途请求。
- **客户端**（`src/client-core.js`、`src/composer-dom.js`、`src/config-card.js`、`src/client-entry.js`）——多会话状态机 + 输入框覆盖层；DOM 门禁（禁用、接管、引用块、弹层）只读探测，按键仲裁只认 Tab/右方向键。
- **隐私边界**——建议请求只包含最近三条用户消息摘要、最终回复摘要与工具调用计数；**绝不包含**系统提示词、思维链、原始工具日志或完整历史；不写会话记录；插件停用后不再发起任何请求。

## 开发

```sh
npm run build   # 重新生成 client.js
npm test        # 61 项测试：单元 / DOM 装置 / 真实 HTTP 端到端
```

要求 Node.js 22.19+（22.x 线）或 24+；兼容的 DSH 版本见 `package.json` 的 `engines.dsh`（当前覆盖 0.2.2–0.4.x，含 0.4.0-rc.2）。CI 在每次推送时自动构建并跑全部测试；打 `v*` 标签自动发布 npm 并创建 GitHub Release。

## 维护者与许可证

项目维护者：[DFYL-CX](https://github.com/DFYL-CX)。

本项目采用 [MIT 许可证](LICENSE)，由 DFYL-CX 独立开发与维护。
