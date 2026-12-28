# Operit LC 使用与开发指南

[返回项目首页](README.md) · [下载与更新日志](https://github.com/LKyaha/Operit-Live-Compact/releases)

## 手动优化与测速

**手动优化**。停止生成，点右上角上下文圆圈，选择「手动优化上下文」。Live Compact 开启时，新版分身会立即在本机重算历史，无需发送消息或调用摘要模型。圆圈菜单显示优化前后估算。手动优化在下一次成功发送后自动回到常规策略。已冻结的会话先恢复。Live Compact 关闭且当前模型启用了自带总结时，同一按钮使用 Operit 的手动总结，会调用总结模型并插入摘要。两者都关闭会提示先启用。Live Compact 运行失败时不会自动转发给总结模型。

Live Compact 优先摘录大型成功工具输出和普通助手回复，包括最近几轮，目标是窗口的一半或当前文本量的 75%，取较小值。摘录可能遗漏细节，原文在本机明文归档并校验，可用 live_compact 回查。不会改写聊天记录。用户要求、系统指令、附件、错误和签名内容可能使目标无法达到。手动模式保留 85% 发送保护。历史重算不包含尚未发送的草稿，服务端计数可能不同。超大历史仍受手机内存、归档空间与钩子时限约束。

**速度**。圆圈左侧上排为提示词处理速度，下排为生成速度。零值留空，达到 1000 tok/s 后用 K 缩写，例如 1.2K、2K。圆圈菜单显示最近最多 5 次已完成请求的平均 Prefill TPS、平均 Decode TPS 和最新一次 TTFT。统计按会话保存在内存里。流式生成时根据最近 5 秒的输出增量估算，结束后优先采用服务端计时，或用请求实际输出 token 数和首末输出之间的耗时校准。接口未提供预填充计时时，提示词处理速度会受网络、排队和缓存影响。

**更新**。版本名采用 `1.12.2+构建号`，以便宿主正确加载 ToolPkg。LC 分身关闭应用版本检查和官方更新历史加载，不会自动向 GitHub 查询 APK。

新版分身的「上下文和总结」可全局单选 自动调节（latest，默认）、论文基准（paper-v1）和实验功能（experimental，自适应估算）。切换后下次检查使用新策略，重置策略估算，保留已归档的折叠。/lc-status 可查看 preset。旧宿主没有传入策略时使用 latest。

开启回合预压缩和发送保护后，在每个会话的归档目录保存最多 512 条已折叠阶段索引。切换到大窗口时，只有对应原文通过完整比对才会复用折叠。保留最近三轮及手动 /lc-full。旧版归档没有此索引，需要在新版完成一次折叠。测试使用合成历史，不代表服务端实际用量。

## 运行环境

基础环境由用户在 Ubuntu 终端配置页选择安装。仅替换 ToolPkg 不会更新终端配置或内置 code_runner。可在 Operit 本地终端运行[只读检测脚本](scripts/check-environment.sh)，输出工具状态，不输出任务数据。首次使用前 runner 环境可能还未创建。检测结果只代表该终端的命令查找情况。

- 文档读取优先使用授权的本地文件工具。调用 file_converter 将 PDF、旧版 DOC 转 TXT 时，先检查输入文件是否可读。缺少依赖时通过 Ubuntu 的 apt 按需安装 poppler-utils 或 libreoffice-writer，复查后执行转换。安装会消耗网络和存储空间，仓库或权限异常会返回错误。扫描件仍需 OCR。
- Python 依赖请调用 code_runner 的 `install_python_packages`，例如 `requests>=2|openpyxl`。运行器使用 `~/.code_runner/py`，系统 pip 安装的库不自动共享。缺少 pip 时尝试用 ensurepip 修复该虚拟环境，保留已有包。若 Ubuntu 缺少 venv 支持，请手动选择安装 python3-venv 和 python3-pip。
- Node 依赖请调用 `install_node_packages`。工作区在 `~/.code_runner/node`。已有锁文件时沿用对应管理器，无锁文件且 pnpm 不可用时尝试 npm。安装器不再清空 npm 缓存或覆盖 npm、pip 和 uv 的源配置。
- Rust 检查 rustc、cargo 和 cc，并在隐藏终端补充 Cargo 可执行目录。缺少工具时请在终端配置页选择 Rust。运行器不再擅自更改 rustup 默认工具链或强制指定 Cargo 镜像。
- 测试使用隔离目录及本地包。Rust 路径测试使用模拟命令，不代替 Android Ubuntu 真机编译。

## 分身版的上下文控制

- 「上下文和总结」顶部显示 Live Compact 的发送钩子状态、本次启动最近处理记录和三个全局开关。主开关停用估算、首发和续发的插件处理，保留回查能力。独立导入 toolpkg 无法添加原生界面。
- 检查发送内容时，当前聊天右上角的上下文环转动并显示省略号或秒数。点开查看本轮耗时、文本字符减少量或未缩短提示。处理完恢复宿主估算百分比。服务端实测 token 可能更高，尤其是图片、附件和工具定义。
- 回合预压缩和发送保护默认开启。普通 CHAT 完成时，取本次输入估算与服务报告输入的较大值，加输出用量。达到当前配置窗口 70% 时预处理旧阶段、校验归档，并给下次请求标记高占用。最多在插件运行时缓存 64 个小阶段的本地摘录，原文相同才复用。此步骤不改聊天记录，不额外调用模型。预压缩数字仅代表候选文本变化。发送与工具续发前按宿主估算检查最终请求，达到 85% 会暂停并给出处理建议。服务端明确拒绝上下文超长且未开始输出时，尝试用更短的请求重发一次。/lc-full 跳过本次 Live Compact 处理。窗口小于 4096、子任务、停用插件或关闭此保护时跳过。无法保证所有图片和工具开销都被准确估算。
- 可选的近期工具结果裁剪默认关闭。文本估算达到配置窗口 70% 时，近期至少 8192 个 UTF-16 单元的成功文本工具结果也可参与归档裁剪。仍执行收益和安全检查。需要细节时用 live_compact 回查。
- Live Compact 可独立运行。只使用 Live Compact 时可关闭原生自动总结，避免重复处理。超出模型窗口时先减少附件、缩短历史或新开会话。OpenAIProvider 遇到明确的 context_length_exceeded 会停止重复发送。
- 运行环境仍手动配置。旧版 Operit Clone 采用临时签名，无法原地升级到 Operit LC。请保留旧分身，导出并核实重要数据后再决定是否卸载。

## Android 分身版

[搜索补丁](patches/operit-v1.12.2-grep.patch) 只随新版 Clone APK 生效。`grep_context` 每次规划和最终筛选各最多等待模型 45 秒。若模型超时或不可用，工具返回已找到的本地匹配并标记为部分结果。工具向主模型说明中断阶段、超时或不可用、结果不完整，并提示用 `grep_code` 核查。没有匹配时返回错误。45 秒不包括文件扫描时间。

[查看 Clone 自动构建和 APK 下载](https://github.com/LKyaha/Operit-Live-Compact/actions/workflows/clone.yml) · [角色卡预设](scripts/clone.py) · [续发补丁](patches/operit-v1.12.2-continuation.patch)

1. 从 [Releases](https://github.com/LKyaha/Operit-Live-Compact/releases) 下载标为 Pre-release 的签名 APK 和 SHA256SUMS。也可以登录 GitHub，打开成功的构建，在 Artifacts 下载 **Operit-LC-signed**（请忽略 unsigned 中间产物），解压并核对 SHA256SUMS。安装其中的 APK，支持 Android 8.0 及以上的 arm64-v8a 设备。
2. 如果同时装有旧分身，请在系统应用信息里确认包名为 `com.ai.assistance.operit.livecompact`。旧版 Operit Clone 的包名以 `.clone` 结尾，聊天记录独立，请保留旧版并先备份。打开 **Operit LC**，在分身中配置自己的模型。包名为 `com.ai.assistance.operit.livecompact`，可与官方版并存，数据独立。已内置插件，不用再导入同名包。
3. 在角色卡中选「代码助手」。它不会替换默认角色。角色默认定位为通用助手，保留编程能力。预设全选该版本设置页可管理的内建工具，另选下列 15 个包。工具仍受全局开关、权限、模型配置与包自身依赖约束。

```text
apk_reverse  browser  code_runner  extended_chat  extended_file_tools
extended_memory_tools  ffmpeg  file_converter  github  operit_editor
plan_mode_tools  system_tools  various_search  workflow  live_compact
```

Live Compact 以 ToolPkg 主包挂接发送流程。所有跟随全局设置的角色默认可用回查子包。新建自定义工具白名单时，默认勾选 use_package 和 live_compact，可以手动取消。升级时为已有自定义角色补选一次 use_package 和 live_compact，后续可自行调整。启用 Live Compact 时，打开上下文设置会检查内置主包和子包。手动优化发现钩子缺失时会尝试重新加载和注册。取消角色的回查权限不等于停止压缩或明文归档。代码助手依赖的包在分身首次初始化时也会全局启用，因此其他跟随全局配置的角色也可能看到这些包。请按需要限制角色权限。

[构建流程](.github/workflows/clone.yml) 固定使用 [Operit v1.12.2 源码](https://github.com/AAswordman/Operit/tree/dbf71916fae9750cfdc9f9a774f5a0fee56633fb)，与商店版本后缀的对应关系未经实机确认。修改插件、宿主补丁、预设或构建配置并推送到 main 时自动执行，也可手动运行。固定签名从 Operit LC 开始生效。以后安装同签名、更高版本号的 Operit LC 即可覆盖更新。构建产物保留 30 天。可在对应提交下运行 `python3 scripts/verify-apk.py <APK路径>` 静态检查包和 DEX 标记，签名另用 Android SDK 的 apksigner 验证。上游 [LGPL-3.0 许可证](https://github.com/AAswordman/Operit/blob/v1.12.2/LICENSE) 与第三方组件许可继续适用。

### 固定签名与升级

Android 版本号为 100000 加 clone.yml 的运行序号。更新应发起新运行，重跑同一次运行不会增加版本号。请保留工作流名称和版本序列。签名任务在独立 runner 中运行，只允许主仓库 main 分支使用 android-signing 环境。密钥缺失、证书不符、包名或版本号不符时，不发布安装包。私钥不随源码分发。自行构建请使用自己的密钥和独立的应用 ID。

正式签名证书 SHA-256 为 `f329549b02f01004b457ebb995f39e26456c6aa21bf726b8257254b0af936750`。可用 Android SDK 的 `apksigner verify --print-certs Operit-LC.apk` 核对。每个 APK 本身的文件哈希会随版本变化。使用 `python3 scripts/check-update.py 旧版.apk 新版.apk` 检查两个固定签名版的证书、包名、对齐和版本号递增。

## 保留原版应用单独使用插件

原版 Operit 可以在包管理中导入[独立插件](Operit-Live-Compact-0.4.6.toolpkg)。原版 [processToolResults](https://github.com/AAswordman/Operit/blob/v1.12.2/app/src/main/java/com/ai/assistance/operit/api/chat/EnhancedAIService.kt#L2252-L2344) 直接续发，不会在一次任务的每次工具返回时调用该钩子。分身版的续发补丁在工具结果返回后额外调用 Live Compact，估算与续发使用同一份请求历史。

## 上游边界

[八个模块及许可证](vendor/) 来自固定提交，保留 [MIT](vendor/LICENSE)、[Apache 2.0](vendor/LICENSE-PENRO) 和 [NOTICE](vendor/NOTICE)。转换仅适配 CommonJS 和无 Node 环境。运行时用 PolicyController、SessionEstimators、shouldOffloadMeasuredIngress、planText、isToolFailure 等做判断。[Operit 适配层](policy.js) 负责输入建模、窗口与会话状态。[归档](archive.js)、摘要、工具及宿主钩子由本项目实现。未移植 DSH 整个运行时、桌面面板、原生 Shadow 工作线程或真实账单与缓存反馈。

## 独立插件安装和两种版本的隐私说明

1. 下载[独立插件](Operit-Live-Compact-0.4.6.toolpkg)，无须解压或卸载应用。
2. 在 Operit 包管理里选择「导入包」，启用 Live Compact 和回查子包 live_compact，允许当前聊天使用该工具。升级时仅保留一个启用版本。
3. 建议先在非敏感测试聊天里试用，按需启用 Operit 原生摘要。禁用插件和子包即可停止工作。

**归档是本机明文副本**，存放在 ToolPkg.getConfigDir("local.operit.livecompact") 返回的目录下的 archives/v1/。包括被裁剪的工具正文、被折叠的历史消息、模型摘要缓存和下述原生总结输入。估算上下文时也可能写入。没有自动过期机制，删除聊天或停用插件后副本可能仍在。需要清理时先停用插件，再按需清理该插件的 archives 目录。

插件不配置独立服务器。回查结果会进入当前聊天模型的上下文。使用 /lc-ai 或开启 /lc-auto 会将所选历史片段和问题发给 Operit 设置的 SUMMARY 模型，可能产生费用。模型可主动读取同一聊天中曾经归档的内容，包括后来从聊天中删除的片段。请避免在包含凭据或隐私的会话中启用。

## 行为与指令

- 保留系统消息、用户输入和最近三个 USER 边界内的回答。受保护推理历史跳过处理。对最近各轮工具结果保留最后两个槽位，更早的成功 XML 输出经 Penro 收益判断后进行裁剪。归档失败则返回原历史。
- 默认以 16384 token 为可用窗口，0.4.6 采用宿主文本估算公式，基本汉字每字 1.5 token，其余每 UTF-16 单元 0.25 token，能识别的模型名使用内置参考费率。未知模型及带路由前缀的模型默认等权。分身版在估算、首发与续发时优先使用宿主提供的有效窗口。估算不代表真实计费或缓存命中。
- Penro 的安全余量与经济决策共同控制折叠。每次重建请求视图，保留用户问题，按旧到新提取完整阶段的回答与关键行。跳过未结束、带附件、错误标记或额外元数据的阶段。重复内容复用归档。初次处理长对话可能触发宿主超时。
- 会话策略、费率、禁用、冻结和部分估算计数保存在本机归档目录中。窗口指令和自动模型摘要开关仅保存在运行时，最多保留 64 个会话。冻结不阻止手动优化或宿主自身的总结。会话禁用会跳过 Live Compact 自动和手动压缩，仍允许回查。
- 消息开头使用下表指令，指令本身也会发给聊天模型。

| 输入 | 本次行为 |
|---|---|
| `/lc-preset latest` | 只在本会话选用 latest、paper-v1 或 experimental。用 default 恢复跟随全局 |
| `/lc-rates 10 1 50` | 依次指定未缓存输入、缓存读取、输出的相对价格，例如每百万 token 的同币种费用。清除用 `/lc-rates default`。切模型后仍沿用指定值 |
| `/lc-disable`、`/lc-enable` | 只在本会话停用或重新启用，保留冻结和策略选择 |
| `/lc-window 65536` | 指定估算用的窗口，范围 4096–4000000 |
| `/lc-freeze`、`/lc-resume` | 暂停或恢复插件压缩，仍可回查 |
| `/lc-auto`、`/lc-local` | 开启或关闭自动模型摘要，默认关闭。开启后每次符合条件的普通发送最多请求一次，估算和工具续发不发起调用。关闭后仍复用既有摘要 |
| `/lc-status` | 将本次估算及处理数量附在发给模型的请求里，需模型转述 |
| `/lc-full 重新检查` | 跳过插件，不能恢复宿主已移除的历史 |
| `/lc-fold 继续` | 即使低于总量阈值也尝试折叠符合条件的旧阶段 |
| `/lc-ai 继续` | 额外允许一次摘要模型调用，后续折叠复用缓存，失败回退本地摘录 |
| `/lc-read 0123456789abcdef 3500 核对原文` | 读取指定归档从偏移 3500 开始的一页，偏移可省略 |

模型可调用 `live_compact:context`，用 `action=find` 和 `query` 搜索，或用 `action=read` 和 16 位 `id` 读取。将返回的 next 作为下一页 offset。每页读取最多 3500 个 UTF-16 单元，查找每页最多扫描 20 个文件、返回 8 项。聊天 ID 由宿主提供，工具参数不能指定其他聊天。编号是内容标签，不提供加密或防篡改能力。

### 策略反馈

插件记录回查编号与匿名计数。每轮对同一份归档翻页只计一次，列目录、空查询、未命中、原生总结回查和预估不计。成功读回旧工作说明此前的压缩可能丢失所需细节，控制器会调整保护时间。最近 256 个回查事件参与跟踪，并发写入或存储故障可能损失部分统计。每次归档搜索最多检查 64 份文件，按文件返回首次命中。latest 和 experimental 达 20 条提示缩小范围，paper-v1 单页超过 20 条返回错误。

### 原生总结回查

Operit LC 启用 Live Compact 后，新生成的自带总结可以附带回查编号。宿主传递生成任务绑定的聊天 ID，插件写入并读回核对本次总结的消息文本和上一份摘要。这里保存的是宿主预处理后的总结输入，工具内容可能已被截短。含受保护标记、附件、超过两百万个 UTF-16 单元、会话不明或写入失败时保留原摘要，不生成新编号。此前的总结无法补录。

使用 `action=index` 分页列举当前会话的归档编号和长度，使用 `action=read` 和 `id=official:十六位编号` 读取总结输入。仅同一会话可读。子任务继续跳过自动压缩，无法核实码表时应向上级或用户确认。独立插件安装在未打补丁的宿主上时，缺少绑定的会话 ID，故不保存原生总结输入。

## 验证

需要 Node.js 18+、zip、unzip 和 POSIX shell，无第三方 npm 依赖。

```sh
node test.cjs
sh build.sh
# 可选，用上游 v1.12.2 的 tools/toolpkg/toolpkg_hook_runner.js 再检查打包后的发送钩子
OPERIT_RUNNER=/path/to/toolpkg_hook_runner.js sh build.sh
```

单轮 10 个长工具结果输入从 100754 缩至 33866，40 轮模拟对话从 80070 缩至 41710。前者直接测试续发钩子输入，不代表原版手机能逐次触发。合成工具历史从 56566 缩至 39812 个 UTF-16 单元。测试覆盖分页还原、会话隔离、摘要缓存、离线回退、受保护内容和存储故障。测试中的 SUMMARY 调用使用模拟返回值。结果不代表真实 token 节省、准确率或缓存命中率。

手机验收可让模型读取一份超过 5000 字、含独特中间标记的非敏感文本，再聊三轮，要求模型通过 live_compact 搜索标记并分页核对。观察工具调用记录。长会话中还需检查宿主钩子超时及原生摘要触发顺序。插件只能处理宿主提供的历史，不能保证覆盖单轮连续工具调用或恢复安装前已丢失的内容。

## 跟踪上游

[版本锁](upstream.json) 记录原始与转换后的 SHA-256。升级先审查差异，再同步和打包。上游更新不会直接修改已安装的插件。

```sh
node scripts/vendor.cjs check    # 比较上游 HEAD，变动时退出码为 2
node scripts/vendor.cjs audit    # 下载锁定的源文件，复核转换
node scripts/parity.mjs /path/to/pinned-checkout  # Node 22+，比较三种策略共 900 组决策
# 审查新提交后再执行以下操作，随后检查 diff 并重跑测试
node scripts/vendor.cjs sync <完整提交SHA>
sh build.sh
```

回查长文本时可用 `action=read`、归档编号和 `query`。第一页的 `match.at` 是命中处在原文中的 UTF-16 偏移量，`match.offset` 是附加片段的起点。继续顺序读取时只传回 `next` 作为 `offset`，不要把附加片段拼进正文。

有两个同一会话、同一数据集的工具归档时，调用 `live_compact:context`，使用 `action=read`、本次 `id` 和前次 `previous_id`。第一页的 `comparison` 展示观察到的当前值，空值不能证明数据没变。若出现 `skipped`、`omitted` 或缺失行，继续读取原文。Python 输出的 `evidence.source=stdout` 表示位置针对解包后的文本，分页游标仍对应原始归档。
