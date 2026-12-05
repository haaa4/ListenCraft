# 第三方组件与许可

听匠（ListenCraft）本身以 **GNU GPL-3.0** 发布。它使用了下面这些第三方组件，各自保留原许可与版权。

| 组件 | 用途 | 许可 | 位置 |
| --- | --- | --- | --- |
| [.NET 10](https://dotnet.microsoft.com/) / ASP.NET Core | 本地 HTTP 服务、单文件运行时 | MIT | 打包进 exe（自包含发布） |
| [Microsoft.Web.WebView2](https://learn.microsoft.com/microsoft-edge/webview2/) | 独立窗口的浏览器内核宿主 | Microsoft 软件许可（可再分发） | NuGet 依赖 |
| [Microsoft.Extensions.FileProviders.Embedded](https://www.nuget.org/packages/Microsoft.Extensions.FileProviders.Embedded) | 把网页资源内嵌进 exe | MIT | NuGet 依赖 |
| [edge-tts](https://github.com/rany2/edge-tts) | 调用微软 Edge 在线语音合成 | GPL-3.0 | `tools/tts_worker.py` 使用，打包为 worker |
| [aiohttp](https://github.com/aio-libs/aiohttp) 等 | edge-tts 的运行时依赖 | Apache-2.0 | 随 worker 打包 |
| [PyInstaller](https://pyinstaller.org/) | 把 worker 打成 exe | GPL-2.0（带 bootloader 例外，允许分发打包产物） | 构建期工具 |
| [lamejs](https://github.com/zhuker/lamejs) | 浏览器端 MP3 编码 | LGPL-3.0 | `wwwroot/vendor/lame.min.js` |
| [Inno Setup](https://jrsoftware.org/isinfo.php) | 生成安装包 | Inno Setup License（自由使用，含再分发许可） | 构建期工具，不随产物分发 |

## 需要注意的三点

1. **lamejs 是 LGPL-3.0**：它以未修改的压缩形式放在 `wwwroot/vendor/lame.min.js`，通过全局变量调用，没有静态链接进本项目代码。分发时请保留本文件与 [LGPL-3.0 全文](https://www.gnu.org/licenses/lgpl-3.0.txt)；如需替换版本，直接替换该文件即可。
2. **edge-tts 的源码获取（GPL-3.0 要求）**：发布的 exe / 安装包里内嵌了用 PyInstaller 打包的 edge-tts（经 `tools/tts_worker.py` 调用）。GPL 要求在分发二进制时让接收者能够拿到对应源码，因此这里明确给出：

   - 上游项目：<https://github.com/rany2/edge-tts>
   - 本项目使用的版本与依赖：`tools/requirements.txt`（`edge-tts==7.3.1`、`pyinstaller==6.22.3`）
   - 本项目的 worker 源码：`tools/tts_worker.py`（原样调用 `edge_tts.Communicate`，未修改 edge-tts 本身）
   - 自行复现二进制：`pip install -r tools/requirements.txt` 后按 [tools/README.md](tools/README.md) 的 `pyinstaller --onedir` 步骤重新打包
   - 也可以直接 `pip download edge-tts==7.3.1 --no-binary :all:` 取得对应源码包

   如果你分发的是自己重新打包的版本（改了 edge-tts 或 worker），请同样提供你的改动。
3. **微软 Edge TTS 的服务条款**：本项目通过 `edge-tts` 使用微软面向 Edge「大声朗读」的在线接口，适合个人与教学等轻量本地场景。大规模、商业或需要 SLA 的用途请改用 Azure 语音服务等有正式授权的接口（`Services/TtsProcessService.cs` 是唯一需要改动的地方）。

## 自带音频

`assets/builtin/` 里的两段音频（提示音「叮咚」、舒伯特《小夜曲》片段）随程序一起分发，仅用于听力试卷的提示音与片头片尾示范。舒伯特作品属公有领域，本仓库使用的录音/合成版本由作者自行准备；如你 fork 后要公开发布，请确认该音频的来源与授权，或直接换成自己的素材。
