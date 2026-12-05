# 听匠 · ListenCraft

一个本地运行的「英语听力试卷音频」制作工具：把文稿粘贴进来，设好参数，一键合成整份试卷音频（MP3 / WAV），并附带一份文本稿。

- 语音合成：微软 Edge TTS（离线缓存，联网生成，不需要 API Key）
- 运行方式：本地网页应用，**装在自己独立的窗口里运行**（WebView2，不借用系统浏览器）；也可源码运行（`启动.bat`）
- 数据保存：编辑内容会自动存在本机（窗口版与浏览器版各存一份）；「保存」会把试卷存进本机**项目库**（`data\projects`），主页可以随时打开
- 版本：1.0.0 ｜ 作者：haaa4 ｜ 许可证：GPL-3.0 ｜ 开源仓库：[haaa4/listencraft](https://github.com/haaa4/listencraft)

---

## 界面

| 编辑器：左边大纲、中间段落、右边参数 | 合成与导出：一键出整份试卷 |
| --- | --- |
| ![编辑器](docs/images/editor.png) | ![合成与导出](docs/images/synth.png) |
| **快速导入：整份文稿粘贴进来，规则写在旁边** | **保存：存进本机项目库，随时能再打开** |
| ![快速导入](docs/images/import.png) | ![保存试卷](docs/images/save.png) |

主页与「关于」：![主页](docs/images/home.png) ![关于](docs/images/about.png)

---

## 一、启动

### 方式 A：安装包（最省事）

双击 **`ListenCraft-1.0.0-setup.exe`**，一路「下一步」即可。

- 装到 `%LOCALAPPDATA%\Programs\ListenCraft`，**不需要管理员权限**，不会弹 UAC
- 自带开始菜单快捷方式，安装页可勾选「创建桌面快捷方式」
- 安装时会检查程序是否正在运行；安装完可直接运行
- 卸载时（设置 → 应用，或开始菜单里的「卸载」）会问一次「是否同时删除本机数据」：选「否」保留项目库与缓存，重装后接着用
- 安装包没有数字签名，SmartScreen 可能提示「未知发布者」，点「更多信息 → 仍要运行」

![安装向导](docs/images/installer.png)

### 方式 B：免安装的单个 exe

双击 **`听匠.exe`**（项目根目录，或 `dist\win-x64\` 下的同一个文件）即可。单个文件，不需要装 .NET、不需要装 Python，Win10 1607+ / Win11 的 64 位系统直接运行。

- 启动后**弹出一个独立的应用窗口**（不再打开系统浏览器），关掉窗口就是退出程序
- 窗口里没有地址栏、书签栏，右键菜单也关掉了，就是一个普通桌面软件的样子
- 想临时用浏览器打开：加参数 `听匠.exe --browser`
- 数据（语音缓存、上传的音频素材）存在 `%LOCALAPPDATA%\ListenCraft\data`，和安装版共用；换位置放 exe 也不会丢
- 想做成「绿色版」：在 exe 旁边建一个 `data` 文件夹，程序就改为读写它
- 想改数据位置：设环境变量 `LISTENCRAFT_DATA=某个目录`（旧变量 `ELS_DATA` 仍兼容）
- 已经在运行时再双击，只会把已有窗口叫到前面来，不会启动第二个
- 端口 5178 被别的程序占用时，会自动换到 5179、5180……
- 有数字签名缺失提示（SmartScreen「未知发布者」）时，点「更多信息 → 仍要运行」

> 窗口用的是系统自带的 WebView2 内核（Win10/11 装了 Microsoft Edge 就有）。万一系统里没有 WebView2 运行时，程序会自动退回用默认浏览器打开，功能不受影响。

### 方式 C：源码运行

1. 双击 **`启动.bat`**。
2. 稍等几秒（首次启动需要编译），**弹出独立窗口**（和 exe 版一样）。
3. 用完后关闭窗口即可停止服务；想用浏览器调试就 `dotnet run -- --browser`。

> 如果窗口没弹出来，手动访问 <http://127.0.0.1:5178>。
> 如果服务已经在运行，再次双击 `启动.bat` 只会把窗口叫到前面，不会重复启动。

### 环境要求

| 项目 | 要求 |
| --- | --- |
| 操作系统 | Windows 10 1607+ / Windows 11（64 位）；安装版与 exe 版均无需 .NET |
| .NET | 仅源码运行需要：.NET 10 SDK（`dotnet --version` 能输出版本号即可） |
| 窗口内核 | WebView2 Runtime（Win10/11 自带 Edge 即已安装；缺失会自动改用默认浏览器） |
| 浏览器 | 仅在 `--browser` 模式或缺少 WebView2 时用到：Edge / Chrome / Firefox |
| 网络 | 需要联网（Edge TTS 在线合成）；合成过的句子会缓存，断网时可用缓存 |

### 自己打包（exe 与安装包）

改完代码后，在项目目录执行：

```powershell
# 只要单文件 exe
powershell -ExecutionPolicy Bypass -File tools\build-exe.ps1

# exe + Inno Setup 安装包（需要装 Inno Setup 6）
powershell -ExecutionPolicy Bypass -File tools\build-installer.ps1
```

`build-exe.ps1` 先把 `tools\dist\edge-tts-worker` 压成 `build\worker.zip`，再发布成单文件 `dist\win-x64\听匠.exe`（约 73 MB）；加 `-FrameworkDependent` 可发布约 3 MB 的小体积版本（目标机器需装 .NET 10 运行时）。
`build-installer.ps1` 在此之上调用 `ISCC.exe` 编译 `installer\ListenCraft.iss`，产出 `dist\installer\ListenCraft-1.0.0-setup.exe`（约 67 MB）；没装 Inno Setup 会自动去注册表里找，找不到会提示下载地址。加 `-SkipExe` 可跳过重新打包 exe，直接重编安装包。

---

## 二、三步做出一套听力音频

1. **从主页开始**：启动后先看到主页 —— 「新建试卷」从空白开始，「打开项目」从项目库或 json 文件继续，「导入文稿」粘贴整份试卷自动分段，或「示例试卷」看看完整的一套长什么样。
2. **组织内容**：左侧是大题与段落结构；点顶部「⚡ 快速导入文稿」，把整份试卷粘贴进去，点「解析预览」→「应用导入」。
3. **调整设置**：右侧「全局设置」调音色、语速、停顿、提示音、背景音乐；选中某一段可以在中间栏单独设置它的音色、重复次数、等待时间。
4. **保存与生成**：按 `Ctrl+S` 保存到项目库（标题栏右侧会显示「已保存 / 未保存」，顶部也会出现橙点提示）；右侧「合成导出」→「生成音频」→ 底部播放条试听 → 导出 **MP3** 或 **WAV**，也可以导出**文本稿**（便于打印或核对）。

> 保存后会明确告诉你文件在哪：右下角提示「已保存到 `…\data\projects\试卷名.json`」，主页的「打开项目文件夹」可以直接在资源管理器里定位。
> 有未保存改动时关闭窗口，会先问你「保存并退出 / 不保存退出 / 取消」。

---

## 三、功能一览

### 段落类型

| 类型 | 用途 | 默认音色 |
| --- | --- | --- |
| 中文指令 | 「听下面五段对话……」 | 中文音色（zh-CN-XiaoxiaoNeural） |
| 英文短文 | 独白、短文理解 | 英文主音色 |
| 英文对话 | `A: …` / `B: …` 多角色 | 角色 A 主音色、角色 B 对白音色 |
| 英文题目 | 题干 | 英文主音色 |
| 英文选项 | A/B/C 选项，每行一条 | 英文主音色 |
| 等待 / 停顿 | 纯静音，留答题时间 | — |
| 提示音 | 一声提示音，提示开始 / 结束（来源可换成自己的音频） | — |
| 自定义音频 | 插入自己的 mp3 / wav / m4a 等现成音频片段 | — |

### 合成参数

- 音色：可在全局与每个段落单独指定（内置 EDGE TTS 常用音色，也支持手写自定义音色名）
- 语速 / 音调 / 音量：全局 + 段落叠加
- 停顿：大题之间、题目后、选项后、句间、重复之间分别可设
- 重复：整段读 N 遍，或逐句读 N 遍（听写训练）
- 朗读内容：**默认不朗读**「英文题目」「英文选项」——这两类段落整段跳过不发声（题目和选项仍会写进试卷 / 文本稿）；要朗读就把两个开关打开
- 提示音：可设开关、是否在大题前响、音量；**默认使用自带的「叮咚」**（随软件分发，无需上传），也可换成合成音，或自己上传的音频文件（支持单响 / 双响）
- 自定义音频：在任意位置插入一段现成音频，可调音量（dB）、播放次数、重复间隔与前后停顿
- 题号朗读：「Question N.」
- 背景音乐：可选本地音频，自动压低音量、淡入淡出

### 自带素材

软件内置两段音频（首次启动自动释放到数据目录的 `assets`，在「用已上传的音频」列表里能看到「（自带）」前缀）：

| 素材 | 时长 | 用途 |
| --- | --- | --- |
| （自带）叮咚.mp3 | 2.1 s | 默认提示音 |
| （自带）海琼斯小夜曲 —— 舒伯特.mp3 | 13 s | 可当背景音乐或片头片尾音乐 |

### 导出

- **MP3**：44.1 kHz / 128 kbps，体积小、通用（7 分钟的试卷约需 30–60 秒编码，按钮上会显示进度）
- **WAV**：44.1 kHz / 16 bit 立体声，无损（体积较大，7 分钟约 72 MB）
- **文本稿**：把整份试卷按顺序导出为 txt（朗读稿，含对话原文、等待标记）
- **试卷**：只导出题目与选项的「题目纸」（含大题名、题号、题干、A/B/C 选项，可选带中文指令），适合直接印给学生
- 导出位置：窗口版默认落在 `%USERPROFILE%\Downloads\听匠`，可以改——合成页下方有「导出位置」一栏，点**「更改…」**选一个自己的目录（比如「我的文档\听力成品」），设置会记住；改过之后还能一键「恢复默认位置」；旁边的「打开文件夹」能直接在资源管理器里打开；导出完成的提示里也会显示位置。浏览器版走浏览器自己的下载目录
- 浏览器支持「另存为」时会边编码边写盘；不支持时退回普通下载

---

## 四、文稿输入规则

完整规则见 **[文稿输入规则.md](文稿输入规则.md)**；也可以点顶部「⚡ 快速导入文稿」，右侧面板里就是同一份规则。

最简单的写法：

```
# 标题: 2026 中考英语听力模拟

[Section 1 短对话]
[指令]
听下面三段对话。每段对话读两遍。
[对话]
A: Excuse me, where is the nearest library?
B: Go along this street and turn left.
[重复 2]
[题目] Where does the man want to go?
[选项]
A. The bank.
B. The library.
C. The post office.
[等待 10]
```

不带任何标签也可以直接粘贴纯文本：中文行自动成为指令段，`A: …` 自动成为对话段，其余英文行自动成为短文段。

小技巧：第一行直接写 `# 2026 中考英语听力模拟（一）`（`#` 后不加冒号）也会被当作试卷标题。

### 让 AI 帮你写稿

不知道怎么写？点顶部「⚡ 快速导入文稿」，面板上有一排：「📋 复制 AI 提示词」会把一段写好的提示词放进剪贴板，旁边是豆包、DeepSeek、Kimi、通义千问、智谱清言、文心一言的入口，任选一个粘贴发送，AI 会按本软件的规则输出整份文稿，复制回来粘进左侧框即可。想先看看提示词写了什么，点「看看提示词」。

---

## 五、目录结构

```
英语听力/
├─ 启动.bat                   源码启动脚本（双击运行）
├─ ListenCraft.csproj
├─ Program.cs                 本地服务：静态页面 + TTS/项目库/素材接口
├─ Services/
│  ├─ AppPaths.cs             运行路径解析（数据目录、内嵌资源、worker 解包）
│  ├─ AppWindow.cs            独立窗口（WebView2）
│  ├─ AppLog.cs               日志（打包版写 data\logs\app.log）
│  ├─ Launcher.cs             端口探测、单实例、打开浏览器、启动横幅
│  ├─ TtsProcessService.cs    调用 edge-tts worker 进程
│  ├─ TtsCache.cs             TTS 结果磁盘缓存
│  └─ EdgeTtsService.cs       音色列表（磁盘缓存 + 内置回退）
├─ tools/
│  ├─ build-exe.ps1           打包单文件 exe
│  ├─ build-installer.ps1     打包 exe + Inno Setup 安装包
│  ├─ launch.ps1              启动逻辑（编译、检测端口、叫出窗口）
│  ├─ tts_worker.py           Edge TTS 工作进程源码（stdin/stdout JSON）
│  ├─ requirements.txt        worker 的 Python 依赖（edge-tts / pyinstaller）
│  └─ dist/edge-tts-worker/   已打包的 worker（程序实际调用这个）
├─ installer/ListenCraft.iss  Inno Setup 安装包脚本
├─ build/
│  ├─ app.ico                 程序图标
│  └─ make_icon.py            用 Pillow 重新生成图标
├─ assets/builtin/            自带音频（叮咚、舒伯特小夜曲），编译时嵌入 exe
├─ dist/win-x64/              打包产物：听匠.exe（单文件）
├─ dist/installer/            打包产物：安装包
├─ docs/images/               README 用的截图
├─ wwwroot/
│  ├─ index.html              界面
│  ├─ css/app.css
│  ├─ img/logo.svg            应用图标（网页内统一用这个）
│  ├─ js/core.js              数据模型、文稿解析、合成计划
│  ├─ js/audio.js             TTS 拉取、拼接混音、波形、播放
│  ├─ js/export.js            MP3 / WAV 流式导出、文本稿与试卷
│  ├─ js/app.js               界面逻辑
│  └─ vendor/lame.min.js      MP3 编码器
├─ data/cache/                TTS 缓存（可随时删）
├─ data/assets/               自己上传的音频素材（文件 + 同名 .json 说明）
├─ data/projects/             项目库：保存的试卷 json（按试卷名）
├─ data/settings.json         设置（导出位置等）
├─ data/logs/app.log          运行日志（打包版排查问题看这里）
└─ .test/                     解析逻辑、界面、窗口版自测（node 运行，开发用）
```

---

## 六、常见问题

**1. 提示「没有找到 dotnet 命令」**
只有源码运行才需要它。安装 .NET 10 SDK：<https://dotnet.microsoft.com/download>，装完重开命令行窗口；或者直接用 `dist\win-x64\听匠.exe`。

**2. 首次启动很慢**
exe 版是秒开；源码方式第一次要编译，约 5～20 秒。exe 版第一次合成语音时会解包语音组件（约 2 秒，只需一次）。

**3. 端口 5178 被占用**
exe 版会自动改用 5179、5180……并打开正确地址；源码方式请关掉占用它的程序，或再次双击 `启动.bat`（若占用的正是本程序，会把已有窗口叫到前面）。

**4. 生成音频失败 / 某些句子报错**
多为网络问题（Edge TTS 需要联网）。检查网络后重试；已成功的句子不会重复生成。

**5. 想清空缓存**
右侧「合成导出」底部有「清空 TTS 缓存」，也可以直接删除数据目录下的 `cache`（exe 版在 `%LOCALAPPDATA%\ListenCraft\data\cache`）。

**6. 换电脑**
点顶部「保存」存到项目库，再把 `data\projects\试卷名.json`（exe 版在 `%LOCALAPPDATA%\ListenCraft\data\projects`）拷到新电脑的同名目录，或在编辑器里「打开 → 从文件选择」载入 `.json`（音频需要重新生成）。语音缓存与上传的素材也在数据目录里，想带着走就整个目录复制过去。

**7. 项目存在哪里？**
默认是本机项目库：`data\projects\试卷名.json`。主页右下角写着完整路径，点「打开项目文件夹」直接在资源管理器里定位到那个文件。想放到别处就用「打开 → 从文件选择」自己挑目录（另存为副本）。

**8. 声音听起来太慢 / 太快**
调「语速」；英语听力一般 -10% ~ 0。

**9. 想插入一段自己的录音 / 新闻音频**
左侧点「＋ 段落」→「自定义音频」，选本地文件即可（自动上传到本机 `data/assets`，不需要联网）。也可以用「用已上传的音频」复用之前传过的文件。

**10. 想把提示音换成自己的音频**
右侧「全局设置 → 提示音 → 来源」选「自定义音频文件」，默认已经选好自带的「（自带）叮咚.mp3」，也可以点一下换成自己上传的文件；改回「合成音」就是原来的合成「叮」，还能选单响 / 双响。

**10.1 题目不想读出来，只印在卷子上**
默认就是不朗读的。「全局设置 → 朗读内容」的两个开关控制「朗读英文题目」「朗读英文选项」，打开才会读；被跳过的段落在左侧大纲里会灰显并标「不朗读」。生成后点「导出试卷」可以拿到只有题目和选项的题目纸。

**11. 项目文件换电脑后音频丢了**
项目 json 只记录素材 id，音频文件本身在 `data/assets`。连这个目录一起拷过去即可；只拷 json 时，重新在段落里选一次文件就好。

**12. 窗口版打开的是一张空白试卷**
窗口版用自己的存储空间（和系统浏览器里那份互不影响）。以前在浏览器里编辑的内容，先在浏览器里「保存」到项目库，再到窗口里「打开」即可。

**13. 窗口白屏 / 弹「窗口启动失败」**
说明系统缺少 WebView2 运行时。Win10/11 装了 Microsoft Edge 一般都有；没有的话装一下「Microsoft Edge WebView2 Runtime」（微软官网免费），或者用 `听匠.exe --browser` 以浏览器方式打开。

**14. 双击没反应 / 想查看到底出了什么错**
打包版没有黑色命令行窗口，运行日志在数据目录的 `logs\app.log`（exe 版：`%LOCALAPPDATA%\ListenCraft\data\logs\app.log`；绿色版：exe 旁的 `data\logs\app.log`）。

**15. 关窗口时提示「还有修改没有保存」**
这是有意的保护：标题栏右侧显示「未保存」或标题带橙点时，关窗会先问你。选「保存并退出」会存进项目库；选「不保存退出」会丢掉这次的改动（本机还留有一份自动草稿，下次启动能从主页「继续编辑」找回）。

**16. 从旧版（英语听力工坊）升级，数据还在吗？**
在。程序改名后数据目录从 `%LOCALAPPDATA%\EnglishListeningStudio` 换成 `%LOCALAPPDATA%\ListenCraft`，首次启动会自动把旧目录整体搬过来（搬不动时继续用旧目录，不会丢东西）。也可以用环境变量 `LISTENCRAFT_DATA` 指定别的位置。

**17. 版本、日志、数据在哪看？**
顶部右上角「ⓘ 关于」：显示版本号、运行模式、数据目录与项目库的位置、日志文件路径，按钮可直接在资源管理器里打开，还能「复制诊断信息」贴给别人排查问题。里面也预留了仓库、反馈、更新日志的链接位。

---

## 七、技术说明

- 后端：ASP.NET Core 最小 API（net10.0-windows），默认监听 `127.0.0.1:5178`（被占用时自动顺延）
- 界面外壳：WinForms 窗口 + WebView2 控件（系统 Edge 内核），打包版为 GUI 子系统程序，双击不闪命令行；缺少 WebView2 时自动退回系统浏览器（也可 `--browser` 强制）
- 前端：原生 HTML/CSS/JS，无框架、无构建步骤
- 语音：`edge-tts`（Python）打包成独立 worker 进程，C# 通过 stdin/stdout 的 JSON 行协议调用，并发 4；结果按「音色+语速+音调+音量+文本」哈希缓存到 `cache`；音色表也落盘缓存，断网时用上次的表
- 混音与导出：浏览器 Web Audio 以 24 kHz 解码、拼接、混音，导出时重采样到 44.1 kHz；MP3 用 lamejs 编码
- 单文件打包：`dotnet publish -r win-x64 --self-contained -p:PublishSingleFile=true`；网页资源用 `ManifestEmbeddedFileProvider` 内嵌进 exe，语音组件压成 `worker.zip` 内嵌、首次使用解包到 `%LOCALAPPDATA%\ListenCraft\worker\<版本>`

---

## 八、开源（GPL-3.0）

本项目的源代码以上 **GNU General Public License v3.0** 发布，见 [LICENSE](LICENSE)。简单说：可以自由使用、修改、再分发，但分发修改后的版本时要同样开源，并保留原作者署名。

### 关于 AI 参与（重要）

本项目的代码与文档主要由 **AI 辅助生成**：作者定义需求、设计架构与交互、编写测试、评审并反复修改，AI 负责产出具体代码与文案。开源时请了解这几点：

- **许可证照常适用**：本仓库以 GPL-3.0 发布。其中可受著作权保护的部分（文档、界面文案、示例试卷、图标、规则与参数设计、整体编排等）由作者主张；而纯粹由模型生成、缺乏人类独创性的代码片段，多数法域并不认为构成作品，作者对其不主张排他权。两种情况的结论是一样的：你可以按 GPL-3.0 自由使用整个项目。
- **按原样提供**：不附带任何担保（见 GPL-3.0 第 15、16 条）。作者不承诺代码中不含与第三方代码相似之处，也不提供商业授权或专利许可。
- **第三方许可是独立的**：打包分发的语音组件来自 [edge-tts](https://github.com/rany2/edge-tts)（GPL-3.0），浏览器端 MP3 编码来自 [lamejs](https://github.com/zhuker/lamejs)（LGPL-3.0），完整清单见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
- **复用建议**：保留本仓库的版权声明与 `LICENSE`，衍生项目同样以 GPL-3.0（或兼容许可）发布即可。若你要用它做商业产品，请注意上面第 2 条与 Edge TTS 的服务条款。

### 仓库里包含的内容

```
ListenCraft.csproj        项目文件（含打包参数）
Program.cs                本地服务与全部 HTTP 接口
Services/*.cs             窗口外壳、路径、日志、TTS 相关
wwwroot/                  全部前端（index.html、css、js、img、vendor/lame.min.js）
assets/builtin/*.mp3      自带的两段音频（编译时嵌入 exe）
tools/tts_worker.py       Edge TTS 工作进程源码
tools/requirements.txt    worker 的 Python 依赖
tools/build-exe.ps1       打包单文件 exe
tools/build-installer.ps1 打包安装包
tools/launch.ps1          源码启动脚本
installer/ListenCraft.iss Inno Setup 安装包脚本
build/app.ico             图标（与 build/make_icon.py）
docs/images/*.png         README 截图
启动.bat                  源码启动入口
README.md                 文档
文稿输入规则.md            文稿规则
CHANGELOG.md              更新记录
THIRD-PARTY-NOTICES.md    第三方组件与许可
LICENSE                   GPL-3.0 全文
.gitignore / .gitattributes / .editorconfig
```

### 不要上传

| 路径 | 原因 |
|---|---|
| `bin/`、`obj/` | 编译中间产物，几百 MB |
| `dist/` | 打好的 exe 与安装包（70/67 MB），应放到 Releases |
| `data/` | 本机数据：语音缓存、上传的音频、你写的试卷——可能包含隐私或版权内容 |
| `tools/dist/edge-tts-worker/`、`build/worker.zip` | 打包好的语音组件（25 MB 二进制），由构建脚本生成 |
| `.pylib/`、`screenshots/` | 本地 Python 依赖与临时截图（`docs/images` 是精选后要上传的；`.test/` 的自测脚本要上传） |
| `*.exe`（根目录）、`*.log`、`*.user`、`.vs/` | 便携版产物、日志与 IDE 个人设置 |

`.gitignore` 已经按上面的清单写好，`git add .` 不会误收。发布 exe 建议用 GitHub Releases 附 `dist\win-x64\听匠.exe` 与 `dist\installer\ListenCraft-1.0.0-setup.exe`。

### 从源码到发布

```powershell
git clone <仓库地址> && cd ListenCraft
dotnet build                       # 编译
powershell -ExecutionPolicy Bypass -File 启动.bat   # 或双击 启动.bat 直接跑
node .test/test.mjs                # 解析逻辑单测（不需要浏览器）
node .test/e2e.mjs                 # 浏览器端到端（需要本机 Chrome）
powershell -ExecutionPolicy Bypass -File tools\build-installer.ps1   # 出 exe + 安装包
```

> 语音组件（`tools/dist/edge-tts-worker`）是二进制，仓库里没有。要自己重新打包，见 [tools/README.md](tools/README.md)。

### 对外发布前的两个小提醒

1. **Edge TTS 的合规性**：本项目通过 `edge-tts` 调用微软在线语音服务，仅适合个人/教学等轻量本地使用；大规模或商业分发请自行评估微软的服务条款，或换成 Azure 语音服务等有正式授权的接口（`TtsProcessService` 是唯一需要改动的地方）。
2. **换了仓库地址要改三处**：`wwwroot/js/app.js` 的 `LINKS` 常量（「关于」界面立刻生效）、本文件第 8 行的仓库链接、`CHANGELOG.md` 末尾的 Release 链接。当前指向 `haaa4/listencraft`。

---

<div align="center">

**听匠** · made by **haaa4**

</div>
