# Operit Live Compact

适用于 Operit AI 的增量上下文压缩插件。保留聊天记录，缩短提交给模型的旧工具输出，支持按会话查找原文和归纳已结束的阶段。

**[下载 0.3.0 测试版 .toolpkg](https://github.com/LKyaha/Operit-Live-Compact/raw/refs/heads/main/Operit-Live-Compact-0.3.0.toolpkg)** · [压缩源码](main.js) · [归档源码](archive.js) · [回查工具](recall.js) · [测试](test.cjs)

基于 [Operit v1.12.2](https://github.com/AAswordman/Operit/tree/v1.12.2) 的 ToolPkg API 1.0.1 开发，目标为 1.12.2+2。已用 Node 和上游测试脚本验证发送钩子，尚未实机验证。移植自 [DSH Live Compact 1.3.0](https://github.com/Tranquillitatis-Lab/dsh-live-compact/tree/108674b0d3f7bf5cbe02dd5cd4ce013be06294cd)。本项目独立维护。

## 两种使用范围

- **原版 Operit + .toolpkg** 在发送钩子实际收到的历史中工作，支持旧对话折叠、长工具结果归档、模型回查和摘要。原版 [processToolResults](https://github.com/AAswordman/Operit/blob/v1.12.2/app/src/main/java/com/ai/assistance/operit/api/chat/EnhancedAIService.kt#L2252-L2344) 直接续发，不会在一次任务的每次工具返回时调用该钩子。
- **可选宿主改动** 在 Operit v1.12.2 源码根目录执行 `git apply --check /path/to/operit-v1.12.2-continuation.patch`，再用 `git apply` 应用[补丁](patches/operit-v1.12.2-continuation.patch)，按 Operit 的构建说明重新编译。仅额外调用 Live Compact 的发送钩子，估算与续发使用同一份请求历史。补丁已检查可应用，未编译、未签名，不能当 APK 导入。自签名应用通常无法覆盖官方签名版本，请先备份数据。

## 上游边界

[六个模块及许可证](vendor/) 来自固定提交，保留 [MIT](vendor/LICENSE)、[Apache 2.0](vendor/LICENSE-PENRO) 和 [NOTICE](vendor/NOTICE)。转换仅适配 CommonJS 和无 Node 环境。运行时用 PolicyController、SessionEstimators、shouldOffloadMeasuredIngress、planText、isToolFailure 等做判断。[Operit 适配层](policy.js) 负责输入建模、窗口与会话状态。[归档](archive.js)、摘要、工具及宿主钩子由本项目实现。未移植 DSH 整个运行时、桌面面板、原生 Shadow 工作线程或真实账单与缓存反馈。

## 安装及隐私

1. 下载上面的 .toolpkg 文件，无须解压或卸载应用。
2. 在 Operit 包管理里选择「导入包」，启用 Live Compact 和回查子包 live_compact，允许当前聊天使用该工具。升级时仅保留一个启用版本。
3. 建议先在非敏感测试聊天里试用，保留 Operit 原生摘要兜底。禁用插件和子包即可停止工作。

**归档是本机明文副本**，存放在 ToolPkg.getConfigDir("local.operit.livecompact") 返回的目录下的 archives/v1/。包括被裁剪的工具正文、被折叠的历史消息和模型摘要缓存。估算上下文时也可能写入。没有自动过期机制，删除聊天或停用插件后副本可能仍在。需要清理时先停用插件，再按需清理该插件的 archives 目录。

插件不配置独立服务器。回查结果会进入当前聊天模型的上下文。使用 /lc-ai 或开启 /lc-auto 会将所选历史片段和问题发给 Operit 设置的 SUMMARY 模型，可能产生费用。模型可主动读取同一聊天中曾经归档的内容，包括后来从聊天中删除的片段。请避免在包含凭据或隐私的会话中启用。

## 行为与指令

- 保留系统消息、用户输入和最近三个 USER 边界内的回答。受保护推理历史跳过处理。对最近各轮工具结果保留最后两个槽位，更早的成功 XML 输出经 Penro 收益判断后进行裁剪。归档失败则返回原历史。
- 默认以 16384 token 为可用窗口，按 ASCII 约 4 字符、非 ASCII 约 1.33 个 UTF-16 单元计一个 token，使用等价输入、缓存和输出权重。宿主补丁在续发时可提供窗口。估算不代表真实计费或缓存命中。
- Penro 的安全余量与经济决策共同控制折叠。每次重建请求视图，保留用户问题，按旧到新提取完整阶段的回答与关键行。跳过未结束、带附件、错误标记或额外元数据的阶段。重复内容复用归档。初次处理长对话可能触发宿主超时。
- 设置只保存在插件运行时内存中，按聊天区分，最多保留 64 个会话，重启或被淘汰后恢复默认。冻结不阻止宿主自身的摘要操作。
- 消息开头使用下表指令，指令本身也会发给聊天模型。

| 输入 | 本次行为 |
|---|---|
| `/lc-window 65536` | 指定估算用的窗口，范围 4096–4000000 |
| `/lc-freeze`、`/lc-resume` | 暂停或恢复插件压缩，仍可回查 |
| `/lc-auto`、`/lc-local` | 开启或关闭自动模型摘要，默认关闭。开启后每次符合条件的普通发送最多请求一次，估算和工具续发不发起调用。关闭后仍复用既有摘要 |
| `/lc-status` | 将本次估算及处理数量附在发给模型的请求里，需模型转述 |
| `/lc-full 重新检查` | 跳过插件，不能恢复宿主已移除的历史 |
| `/lc-fold 继续` | 即使低于总量阈值也尝试折叠符合条件的旧阶段 |
| `/lc-ai 继续` | 额外允许一次摘要模型调用，后续折叠复用缓存，失败回退本地摘录 |
| `/lc-read 0123456789abcdef 3500 核对原文` | 读取指定归档从偏移 3500 开始的一页，偏移可省略 |

模型可调用 `live_compact:context`，用 `action=find` 和 `query` 搜索，或用 `action=read` 和 16 位 `id` 读取。将返回的 next 作为下一页 offset。每页读取最多 3500 个 UTF-16 单元，查找每页最多扫描 20 个文件、返回 8 项。聊天 ID 由宿主提供，工具参数不能指定其他聊天。编号是内容标签，不提供加密或防篡改能力。

## 验证

需要 Node.js 18+、zip、unzip 和 POSIX shell，无第三方 npm 依赖。

```sh
node test.cjs
sh build.sh
# 可选，用上游 v1.12.2 的 tools/toolpkg/toolpkg_hook_runner.js 再检查打包后的发送钩子
OPERIT_RUNNER=/path/to/toolpkg_hook_runner.js sh build.sh
```

单轮 10 个长工具结果输入从 100754 缩至 33714，40 轮模拟对话从 80070 缩至 43956。前者直接测试续发钩子输入，不代表原版手机能逐次触发。合成工具历史从 56566 缩至 39774 个 UTF-16 单元。测试覆盖分页还原、会话隔离、摘要缓存、离线回退、受保护内容和存储故障。测试中的 SUMMARY 调用使用模拟返回值。结果不代表真实 token 节省、准确率或缓存命中率。

手机验收可让模型读取一份超过 5000 字、含独特中间标记的非敏感文本，再聊三轮，要求模型通过 live_compact 搜索标记并分页核对。观察工具调用记录。长会话中还需检查宿主钩子超时及原生摘要触发顺序。插件只能处理宿主提供的历史，不能保证覆盖单轮连续工具调用或恢复安装前已丢失的内容。

## 跟踪上游

[版本锁](upstream.json) 记录原始与转换后的 SHA-256。升级先审查差异，再同步和打包。上游更新不会直接修改已安装的插件。

```sh
node scripts/vendor.cjs check    # 比较上游 HEAD，变动时退出码为 2
node scripts/vendor.cjs audit    # 下载锁定的源文件，复核转换
node scripts/parity.mjs /path/to/pinned-checkout  # Node 22+，比较 300 组决策
# 审查新提交后再执行以下操作，随后检查 diff 并重跑测试
node scripts/vendor.cjs sync <完整提交SHA>
sh build.sh
```
