# Operit Live Compact

适用于 Operit AI 的增量上下文压缩插件。保留聊天记录，缩短提交给模型的旧工具输出，支持按会话查找原文和归纳已结束的阶段。

**[下载 0.4.1 测试版 .toolpkg](https://github.com/LKyaha/Operit-Live-Compact/raw/refs/heads/main/Operit-Live-Compact-0.4.1.toolpkg)** · [压缩源码](main.js) · [归档源码](archive.js) · [回查工具](recall.js) · [测试](test.cjs)

基于 [Operit v1.12.2](https://github.com/AAswordman/Operit/tree/v1.12.2) 的 ToolPkg API 1.0.1 开发，目标为 1.12.2+2。已用 Node 和上游测试脚本验证发送钩子，尚未实机验证。移植自 [DSH Live Compact 1.3.0](https://github.com/Tranquillitatis-Lab/dsh-live-compact/tree/108674b0d3f7bf5cbe02dd5cd4ce013be06294cd)。本项目独立维护。

## 分身版 0.4.1 的上下文控制

- 「上下文和总结」顶部显示 Live Compact 的发送钩子状态、本次启动最近处理记录和三个全局开关。主开关停用估算、首发和续发的插件处理，保留回查能力。独立导入 toolpkg 无法添加原生界面。
- 检查发送内容时，当前聊天右上角的上下文环转动并显示“压缩”或秒数。点开查看本轮耗时、文本字符减少量或未缩短提示。处理完恢复宿主估算百分比。服务端实测 token 可能更高，尤其是图片、附件和工具定义。
- 回合预压缩和发送保护默认开启。普通 CHAT 完成时，取本次输入估算与服务报告输入的较大值，加输出用量。达到当前配置窗口 70% 时预处理旧阶段、校验归档，并给下次请求标记高占用。最多在插件运行时缓存 64 个小阶段的本地摘录，原文相同才复用。此步骤不改聊天记录，不额外调用模型。预压缩数字仅代表候选文本变化。发送与工具续发前按宿主估算检查最终请求，达到 85% 会暂停并给出处理建议。/lc-full 仍受发送保护。窗口小于 4096、子任务、停用插件或关闭此保护时跳过。无法保证所有图片和工具开销都被准确估算。
- 可选的近期工具结果裁剪默认关闭。文本估算达到配置窗口 70% 时，近期至少 8192 个 UTF-16 单元的成功文本工具结果也可参与归档裁剪。仍执行收益和安全检查。需要细节时用 live_compact 回查。
- 建议保留自带总结，长文档可先试 0.65 的总结阈值。超出模型窗口时先减少附件、缩短历史或新开会话。OpenAIProvider 遇到明确的 context_length_exceeded 会停止重复发送。
- 运行环境仍手动配置。旧版 Operit Clone 采用临时签名，无法原地升级到 Operit LC。请保留旧分身，导出并核实重要数据后再决定是否卸载。

## Android 分身版

[查看 Clone 自动构建和 APK 下载](https://github.com/LKyaha/Operit-Live-Compact/actions/workflows/clone.yml) · [角色卡预设](scripts/clone.py) · [续发补丁](patches/operit-v1.12.2-continuation.patch)

1. 登录 GitHub，打开成功的构建，在 Artifacts 下载 **Operit-LC-signed**（请忽略 unsigned 中间产物），解压并核对 SHA256SUMS。安装其中的 APK，支持 Android 8.0 及以上的 arm64-v8a 设备。
2. 打开 **Operit LC**，在分身中配置自己的模型。包名为 `com.ai.assistance.operit.livecompact`，可与官方版并存，数据独立。已内置插件，不用再导入同名包。
3. 在角色卡中选「代码助手」。它不会替换默认角色。预设全选该版本设置页可管理的内建工具，另选下列 15 个包。工具仍受全局开关、权限、模型配置与包自身依赖约束。

```text
apk_reverse  browser  code_runner  extended_chat  extended_file_tools
extended_memory_tools  ffmpeg  file_converter  github  operit_editor
plan_mode_tools  system_tools  various_search  workflow  live_compact
```

Live Compact 以 ToolPkg 主包挂接发送流程。所有跟随全局设置的角色默认可用回查子包。新建自定义工具白名单时，默认勾选 use_package 和 live_compact，可以手动取消。已有显式保存的白名单不强制改写。取消角色的回查权限不等于停止压缩或明文归档。代码助手依赖的包在分身首次初始化时也会全局启用，因此其他跟随全局配置的角色也可能看到这些包。请按需要限制角色权限。

[构建流程](.github/workflows/clone.yml) 固定使用 [Operit v1.12.2 源码](https://github.com/AAswordman/Operit/tree/dbf71916fae9750cfdc9f9a774f5a0fee56633fb)，与商店版本后缀的对应关系未经实机确认。修改插件、宿主补丁、预设或构建配置并推送到 main 时自动执行，也可手动运行。固定签名从 Operit LC 开始生效。以后安装同签名、更高版本号的 Operit LC 即可覆盖更新。构建产物保留 30 天。可在对应提交下运行 `python3 scripts/verify-apk.py <APK路径>` 静态检查包和 DEX 标记，签名另用 Android SDK 的 apksigner 验证。上游 [LGPL-3.0 许可证](https://github.com/AAswordman/Operit/blob/v1.12.2/LICENSE) 与第三方组件许可继续适用。

### 固定签名与升级

Android 版本号为 100000 加 clone.yml 的运行序号。更新应发起新运行，重跑同一次运行不会增加版本号。请保留工作流名称和版本序列。签名任务在独立 runner 中运行，只允许主仓库 main 分支使用 android-signing 环境。密钥缺失、证书不符、包名或版本号不符时，不发布安装包。私钥不随源码分发。自行构建请使用自己的密钥和独立的应用 ID。

正式签名证书 SHA-256 为 `f329549b02f01004b457ebb995f39e26456c6aa21bf726b8257254b0af936750`。可用 Android SDK 的 `apksigner verify --print-certs Operit-LC.apk` 核对。每个 APK 本身的文件哈希会随版本变化。使用 `python3 scripts/check-update.py 旧版.apk 新版.apk` 检查两个固定签名版的证书、包名、对齐和版本号递增。

## 保留原版应用单独使用插件

原版 Operit 可以在包管理中导入上面的 .toolpkg。原版 [processToolResults](https://github.com/AAswordman/Operit/blob/v1.12.2/app/src/main/java/com/ai/assistance/operit/api/chat/EnhancedAIService.kt#L2252-L2344) 直接续发，不会在一次任务的每次工具返回时调用该钩子。分身版的续发补丁在工具结果返回后额外调用 Live Compact，估算与续发使用同一份请求历史。

## 上游边界

[六个模块及许可证](vendor/) 来自固定提交，保留 [MIT](vendor/LICENSE)、[Apache 2.0](vendor/LICENSE-PENRO) 和 [NOTICE](vendor/NOTICE)。转换仅适配 CommonJS 和无 Node 环境。运行时用 PolicyController、SessionEstimators、shouldOffloadMeasuredIngress、planText、isToolFailure 等做判断。[Operit 适配层](policy.js) 负责输入建模、窗口与会话状态。[归档](archive.js)、摘要、工具及宿主钩子由本项目实现。未移植 DSH 整个运行时、桌面面板、原生 Shadow 工作线程或真实账单与缓存反馈。

## 独立插件安装和两种版本的隐私说明

1. 下载上面的 .toolpkg 文件，无须解压或卸载应用。
2. 在 Operit 包管理里选择「导入包」，启用 Live Compact 和回查子包 live_compact，允许当前聊天使用该工具。升级时仅保留一个启用版本。
3. 建议先在非敏感测试聊天里试用，保留 Operit 原生摘要兜底。禁用插件和子包即可停止工作。

**归档是本机明文副本**，存放在 ToolPkg.getConfigDir("local.operit.livecompact") 返回的目录下的 archives/v1/。包括被裁剪的工具正文、被折叠的历史消息和模型摘要缓存。估算上下文时也可能写入。没有自动过期机制，删除聊天或停用插件后副本可能仍在。需要清理时先停用插件，再按需清理该插件的 archives 目录。

插件不配置独立服务器。回查结果会进入当前聊天模型的上下文。使用 /lc-ai 或开启 /lc-auto 会将所选历史片段和问题发给 Operit 设置的 SUMMARY 模型，可能产生费用。模型可主动读取同一聊天中曾经归档的内容，包括后来从聊天中删除的片段。请避免在包含凭据或隐私的会话中启用。

## 行为与指令

- 保留系统消息、用户输入和最近三个 USER 边界内的回答。受保护推理历史跳过处理。对最近各轮工具结果保留最后两个槽位，更早的成功 XML 输出经 Penro 收益判断后进行裁剪。归档失败则返回原历史。
- 默认以 16384 token 为可用窗口，按 ASCII 约 4 字符、非 ASCII 约 1.33 个 UTF-16 单元计一个 token，使用等价输入、缓存和输出权重。0.4.1 分身版在估算、首发与续发时优先使用宿主提供的有效窗口。估算不代表真实计费或缓存命中。
- Penro 的安全余量与经济决策共同控制折叠。每次重建请求视图，保留用户问题，按旧到新提取完整阶段的回答与关键行。跳过未结束、带附件、错误标记或额外元数据的阶段。重复内容复用归档。初次处理长对话可能触发宿主超时。
- 分身版三个全局开关持久保存。聊天指令设置只保存在插件运行时内存中，按聊天区分，最多保留 64 个会话，重启或被淘汰后恢复默认。冻结不阻止宿主自身的摘要操作。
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
