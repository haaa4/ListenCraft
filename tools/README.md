# tools/ — 语音组件与打包脚本

## tts_worker.py 是什么

`听匠` 调用微软 Edge TTS 生成语音。由于 Edge TTS 的握手需要一套会随版本变化的签名算法（`Sec-MS-GEC` v2），直接在 C# 里复刻不现实，所以这里用 Python 社区库 [`edge-tts`](https://github.com/rany2/edge-tts) 做成一个常驻子进程：

- C# 通过 **stdin 逐行写 JSON 请求**、**stdout 逐行读 JSON 结果**
- 请求：`{"id":"t1","text":"...","voice":"en-US-AriaNeural","rate":"-5%","pitch":"+0Hz","volume":"+0%","out":"D:\\...\\a.mp3"}`
- 结果：`{"id":"t1","ok":true}` 或 `{"id":"t1","ok":false,"error":"..."}`
- 内部对同一进程内最多 4 个并发合成，写完先落临时文件再 `os.replace`，避免读到半个文件
- **必须**用 UTF-8 读写 stdio（`sys.stdin/stdout.reconfigure(encoding="utf-8")`），否则中文路径会乱码

## 为什么仓库里没有 worker 的可执行文件

`tools/dist/edge-tts-worker/` 是 PyInstaller 打出来的 25 MB 二进制（含 Python 运行时），不适合进 Git。仓库只保留源码与依赖清单，想自己构建就按下面做。

## 自己构建 worker

需要 **Python 3.10+**（本机开发时用的是 3.12）。

```powershell
cd tools
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

pyinstaller --noconfirm --clean --onedir --name edge-tts-worker tts_worker.py
# 产物：tools\dist\edge-tts-worker\edge-tts-worker.exe
```

然后验证一下：

```powershell
'{"id":"t1","text":"Hello.","voice":"en-US-AriaNeural","rate":"+0%","pitch":"+0Hz","volume":"+0%","out":"D:\\tmp\\t1.mp3"}' |
  .\dist\edge-tts-worker\edge-tts-worker.exe
# 期望输出：{"id":"t1","ok":true}，并生成 t1.mp3
```

## 程序到哪找 worker

启动时按顺序找（`Services/AppPaths.cs` 的 `EnsureWorker`）：

1. `<程序目录>\tools\edge-tts-worker\edge-tts-worker.exe`
2. `<程序目录>\tools\dist\edge-tts-worker\edge-tts-worker.exe`
3. `<exe 所在目录>\tools\...`
4. 都没有时，把内嵌在 exe 里的 `worker.zip` 解到 `%LOCALAPPDATA%\ListenCraft\worker\<版本>\`

所以源码运行时只要 1 或 2 存在即可；打包 exe 时 `build-exe.ps1` 会自动把 2 压成 `build\worker.zip` 嵌进去。

## 打包脚本

| 脚本 | 作用 |
| --- | --- |
| `build-exe.ps1` | 打单文件 exe（内嵌网页 + worker.zip）。参数：`-Runtime win-x64\|win-arm64\|win-x86`、`-FrameworkDependent`、`-SkipWorkerZip` |
| `build-installer.ps1` | 先打 exe，再用 Inno Setup 编译安装包。参数：`-Runtime`、`-Iscc <路径>`、`-SkipExe` |
| `launch.ps1` | `启动.bat` 调用的启动逻辑（编译、检测端口、叫出已有窗口） |

> `build-installer.ps1` 需要 [Inno Setup 6](https://jrsoftware.org/isdl.php)，默认会在 `D:\Inno Setup 6\`、Program Files、注册表里找 `ISCC.exe`。
