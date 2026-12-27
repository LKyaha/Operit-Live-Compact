# Operit Live Compact

为 Operit AI 的长对话和连续工具调用节省上下文。Live Compact 把冗长的工具结果和已完成的对话阶段存到本机，发给模型时只保留摘录。需要细节时，模型可以用 `live_compact` 在当前会话的归档中搜索原文。聊天记录保持原样。

**[下载 Android 测试版 · 查看更新日志](https://github.com/LKyaha/Operit-Live-Compact/releases)**　[下载独立插件](https://github.com/LKyaha/Operit-Live-Compact/raw/refs/heads/main/Operit-Live-Compact-0.4.4.toolpkg)　[使用与开发指南](GUIDE.md)

## 选哪个版本

| 想做的事 | 安装方式 |
| --- | --- |
| 在聊天里手动优化上下文、查看速度、压缩工具续发内容 | 安装 **Operit LC** 签名 APK。支持 Android 8.0 及以上 arm64 设备，已内置插件，可与官方版共存，数据独立。 |
| 继续使用原版 Operit，在发送前压缩历史并回查原文 | 在包管理器导入 **.toolpkg**。独立插件不包含原生菜单、测速和工具续发补丁。 |

同签名的 Operit LC 可以覆盖升级。安装前请备份重要数据。应用不会自动查询 GitHub，下载和版本说明都在 [Releases](https://github.com/LKyaha/Operit-Live-Compact/releases)。

## 在 Operit LC 中使用

1. 在「上下文和总结」开启 Live Compact。默认使用 `latest`，也可以选 `paper-v1` 或 `experimental`。只用 Live Compact 时可以关闭自带总结。
2. 开启发送保护后，回合结束时用量达到窗口的 70% 会预压缩。发送前估算仍达 85% 时会暂停发送。
3. 需要主动缩短历史时，停止生成，点聊天右上角圆圈，选择「手动优化上下文」。下一次成功发送后自动恢复常规策略。关闭 Live Compact 后，若启用了自带总结，该按钮会调用总结模型。
4. 圆圈左侧上排显示提示词处理速度，下排显示生成速度。点开可看上下文用量、最近最多 5 次请求的平均速度和最近一次首字延迟。

开启 Live Compact 和自带总结时，新的总结可附带[本会话回查编号](GUIDE.md#原生总结回查)。只使用 Live Compact 时可以保持自带总结关闭。

**隐私和限制**　原文以明文归档在本机，删除聊天后归档可能仍保留。回查的内容会进入模型请求。图片不会压缩，长附件、受保护内容和服务端计数差异仍可能造成超限。[了解归档、清理和模型调用](GUIDE.md)

## 项目进展

[查看与 DSH Live Compact 1.3.2 的逐项差异](PORTING.md)。三种预设已接入回读反馈和会话级控制。缓存重写采用本地估算，跨段摘要编辑尚未移植。

| 模块 | 当前状态 |
| --- | --- |
| [压缩策略](policy.js)与[本地归档](archive.js) | 已接入三种策略，支持归档校验、[分页回查](recall.js)和会话隔离。合成历史测试覆盖存储故障和模型窗口切换。 |
| [Android 集成](patches/) | 已接入工具续发、手动优化、发送保护和测速。签名 APK 已在真机验证覆盖升级、工具包加载和 9 种语言资源。 |
| 仍需验证 | 不同模型服务的缓存统计、带图片的超长请求和低内存设备上的长会话表现。速度是客户端可获得的测量值或估算值。 |

## 源码和上游

基于 [Operit v1.12.2](https://github.com/AAswordman/Operit/tree/v1.12.2) 和 [DSH Live Compact 1.3.2](https://github.com/Tranquillitatis-Lab/dsh-live-compact/tree/de9520734916f03d8d2290aec3f5c01775ed43a4) 独立维护。仓库包含[插件入口](main.js)、[宿主补丁](patches/)、[角色预设](scripts/clone.py)和[签名构建流程](.github/workflows/clone.yml)。构建时拉取固定版本的宿主源码。上游变更经过审查和测试后再同步。

[构建与测试](GUIDE.md#验证) · [跟踪上游](GUIDE.md#跟踪上游) · [移植范围与许可](GUIDE.md#上游边界)
