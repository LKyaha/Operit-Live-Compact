# Operit Live Compact

适用于 Operit AI 的增量上下文压缩插件。保留聊天记录，缩短提交给模型的旧工具输出，支持按会话查找原文和归纳已结束的阶段。

**[下载 0.2.0 测试版 .toolpkg](https://github.com/LKyaha/Operit-Live-Compact/raw/refs/heads/main/Operit-Live-Compact-0.2.0.toolpkg)** · [压缩源码](main.js) · [归档源码](archive.js) · [回查工具](recall.js) · [测试](test.cjs)

基于 [Operit v1.12.2](https://github.com/AAswordman/Operit/tree/v1.12.2) 的 ToolPkg API 1.0.1 开发，目标为 1.12.2+2。已用 Node 和上游测试脚本验证发送钩子，尚未实机验证。参考 [DSH Live Compact](https://github.com/Tranquillitatis-Lab/dsh-live-compact) 的思路独立实现，与上游无隶属关系。

## 安装及隐私

1. 下载上面的 .toolpkg 文件，无须解压或卸载应用。
2. 在 Operit 包管理里选择「导入包」，启用 Live Compact 和回查子包 live_compact，允许当前聊天使用该工具。升级时仅保留一个启用版本。
3. 建议先在非敏感测试聊天里试用，保留 Operit 原生摘要兜底。禁用插件和子包即可停止工作。

**归档是本机明文副本**，存放在 ToolPkg.getConfigDir("local.operit.livecompact") 返回的目录下的 archives/v1/。包括被裁剪的工具正文、被折叠的历史消息和模型摘要缓存。估算上下文时也可能写入。没有自动过期机制，删除聊天或停用插件后副本可能仍在。需要清理时先停用插件，再按需清理该插件的 archives 目录。

插件不配置独立服务器。回查结果会进入当前聊天模型的上下文。使用 /lc-ai 会将所选历史片段和问题发给 Operit 设置的 SUMMARY 模型，可能产生费用。模型可主动读取同一聊天中曾经归档的内容，包括后来从聊天中删除的片段。请避免在包含凭据或隐私的会话中启用。

## 行为与指令

- 普通聊天自动运行。保留系统消息、用户输入、最后三个 USER 边界起的消息及受保护的推理历史。遇到无法识别的历史格式、缺少聊天 ID、归档写入或校验失败时跳过处理。
- 成功工具返回的标准 XML 正文达到 4096 个 UTF-16 单元时，保留头部约 1024、尾部约 512 和 LC# 编号。相同内容复用已验证记录。不会主动改写聊天数据库。
- 处理后历史仍超过 32000 个 UTF-16 单元时，从早到晚折叠足够长的完整旧轮次。保留用户问题，对回答做首尾摘录、关键行和工具名提取。跳过未结束、带附件、错误标记或额外元数据的阶段。阈值是字符启发式，不能等同模型 token 数。
- 消息开头使用下表指令，指令本身也会发给聊天模型。

| 输入 | 本次行为 |
|---|---|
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

合成工具历史从 56566 缩至 39774 个 UTF-16 单元。测试覆盖分页还原、会话隔离、摘要缓存、离线回退、受保护内容和存储故障。测试中的 SUMMARY 调用使用模拟返回值。结果不代表真实 token 节省、准确率或缓存命中率。

手机验收可让模型读取一份超过 5000 字、含独特中间标记的非敏感文本，再聊三轮，要求模型通过 live_compact 搜索标记并分页核对。观察工具调用记录。长会话中还需检查宿主钩子超时及原生摘要触发顺序。插件只能处理宿主提供的历史，不能保证覆盖单轮连续工具调用或恢复安装前已丢失的内容。
