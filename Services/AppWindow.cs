using System.Diagnostics;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace ListenCraft.Services;

/// <summary>
/// 独立的应用程序窗口：用 WebView2（系统自带的 Edge 内核）承载界面，
/// 不依赖用户默认浏览器，也没有地址栏、标签页之类的浏览器外壳。
/// </summary>
public sealed class AppWindow : Form
{
    private static AppWindow? _current;

    private readonly WebView2 _view = new();
    private readonly AppPaths _paths;
    private readonly string _url;
    private readonly bool _devtools;
    private readonly string? _capturePath;
    private readonly int _captureDelay;

    /// <summary>页面里是否有未保存的修改（由页面 postMessage 同步过来）。</summary>
    private bool _dirty;

    /// <summary>页面已经确认可以关闭（点了保存并退出 / 不保存退出）。</summary>
    private bool _allowClose;

    /// <summary>最近一次导出实际落盘的完整路径（页面用来显示「存到哪」）。</summary>
    public static string? LastExportPath { get; private set; }

    /// <summary>把正在运行的窗口叫到最前面（第二次双击 exe 时用）。</summary>
    public static bool TryFocusCurrent()
    {
        var window = _current;
        if (window is null || window.IsDisposed) return false;
        try
        {
            window.BeginInvoke(() =>
            {
                if (window.WindowState == FormWindowState.Minimized)
                    window.WindowState = FormWindowState.Normal;
                window.Show();
                window.Activate();
                SetForegroundWindow(window.Handle);
            });
            return true;
        }
        catch { return false; }
    }

    /// <summary>
    /// 弹系统的「选择文件夹」对话框。返回 false 表示当前不是窗口模式（没法弹对话框）。
    /// 返回 true 但 <paramref name="picked"/> 为 null 表示用户取消了。
    /// </summary>
    public static bool TryPickFolder(string initial, out string? picked)
    {
        picked = null;
        var window = _current;
        if (window is null || window.IsDisposed) return false;

        string? result = null;
        try
        {
            window.Invoke(new Action(() =>
            {
                using var dlg = new FolderBrowserDialog
                {
                    Description = "选择导出文件夹（导出的 MP3 / WAV / 文本稿 / 试卷都会放在这里）",
                    UseDescriptionForTitle = true,
                    ShowNewFolderButton = true,
                    SelectedPath = Directory.Exists(initial) ? initial : ""
                };
                if (dlg.ShowDialog(window) == DialogResult.OK) result = dlg.SelectedPath;
            }));
        }
        catch { return false; }

        picked = result;
        return true;
    }

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    public AppWindow(string url, AppPaths paths, bool devtools = false, string? capturePath = null, int captureDelay = 1800)
    {
        _url = url;
        _paths = paths;
        _devtools = devtools;
        _capturePath = capturePath;
        _captureDelay = captureDelay;

        Text = AppPaths.ProductName;
        ClientSize = new Size(1440, 900);
        MinimumSize = new Size(1024, 680);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.White;
        Font = SystemFonts.MessageBoxFont;

        try
        {
            var exe = Environment.ProcessPath;
            if (exe is not null) Icon = Icon.ExtractAssociatedIcon(exe);
        }
        catch { /* 图标拿不到就算了 */ }

        _view.Dock = DockStyle.Fill;
        _view.DefaultBackgroundColor = Color.White;
        Controls.Add(_view);

        _current = this;
        FormClosed += (_, _) => { if (ReferenceEquals(_current, this)) _current = null; };
    }

    /// <summary>系统是否装了 Edge WebView2 运行时（Win10/11 绝大多数机器都有）。</summary>
    public static bool RuntimeAvailable()
    {
        try
        {
            var version = CoreWebView2Environment.GetAvailableBrowserVersionString();
            return !string.IsNullOrWhiteSpace(version);
        }
        catch
        {
            return false;
        }
    }

    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);

        CoreWebView2 core;
        try
        {
            var userData = Path.Combine(_paths.LocalRoot, "webview");
            var env = await CoreWebView2Environment.CreateAsync(null, userData);
            await _view.EnsureCoreWebView2Async(env);
            core = _view.CoreWebView2;
        }
        catch (Exception ex)
        {
            MessageBox.Show(this,
                "内置窗口组件启动失败：\n" + ex.Message + "\n\n会改用系统浏览器打开界面。",
                AppPaths.ProductName, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            if (_capturePath is null)
                try { Process.Start(new ProcessStartInfo(_url) { UseShellExecute = true }); } catch { }
            Close();
            return;
        }

        var settings = core.Settings;
        settings.AreDefaultContextMenusEnabled = false;
        settings.IsStatusBarEnabled = false;
        settings.AreDevToolsEnabled = _devtools;
        settings.IsZoomControlEnabled = false;
        settings.IsSwipeNavigationEnabled = false;
        settings.IsPasswordAutosaveEnabled = false;
        settings.IsGeneralAutofillEnabled = false;
        settings.AreBrowserAcceleratorKeysEnabled = false;

        core.DocumentTitleChanged += (_, _) =>
        {
            var title = core.DocumentTitle?.Trim();
            if (string.IsNullOrWhiteSpace(title))
            {
                Text = AppPaths.ProductName;
                return;
            }
            // 页面标题里已经带品牌名时不再重复追加
            Text = title.Contains(AppPaths.ProductName, StringComparison.Ordinal)
                ? title
                : title + " — " + AppPaths.ProductName;
        };

        // 页面里 target=_blank / window.open 交给系统浏览器，避免弹出没有地址栏的新窗口
        core.NewWindowRequested += (_, args) =>
        {
            args.Handled = true;
            try { Process.Start(new ProcessStartInfo(args.Uri) { UseShellExecute = true }); } catch { }
        };

        // 导出的 MP3 / WAV / 文本稿 / 试卷统一落到「下载\听匠」文件夹，重名自动加序号
        // 写入期间文件名以 .part 结尾，写完（Completed）再改成真正的扩展名，避免用户打开半成品
        core.DownloadStarting += (_, args) =>
        {
            try
            {
                var dir = _paths.ExportDir;
                Directory.CreateDirectory(dir);
                var name = Path.GetFileName(args.ResultFilePath);
                if (string.IsNullOrWhiteSpace(name)) name = "download";
                var finalPath = UniquePath(dir, name);
                var tempPath = finalPath + ".part";
                args.ResultFilePath = tempPath;
                args.Handled = true;
                LastExportPath = finalPath;
                AppLog.Write("开始导出：" + tempPath);

                var op = args.DownloadOperation;
                if (op is null) return;
                op.StateChanged += (_, _) =>
                {
                    try
                    {
                        if (op.State == CoreWebView2DownloadState.Completed)
                        {
                            if (File.Exists(tempPath))
                            {
                                File.Move(tempPath, finalPath, overwrite: true);
                                AppLog.Write("导出完成：" + finalPath + "（" + new FileInfo(finalPath).Length + " 字节）");
                            }
                        }
                        else if (op.State == CoreWebView2DownloadState.Interrupted)
                        {
                            if (File.Exists(tempPath)) File.Delete(tempPath);
                            AppLog.Write("导出中断：" + op.InterruptReason);
                        }
                    }
                    catch (Exception ex)
                    {
                        AppLog.Write("导出收尾失败：" + ex.Message);
                    }
                };
            }
            catch (Exception ex)
            {
                AppLog.Write("下载重定向失败：" + ex.Message);
            }
        };

        core.NavigationCompleted += async (_, args) =>
        {
            if (_capturePath is null || !args.IsSuccess) return;
            await Task.Delay(_captureDelay);
            try
            {
                using var stream = File.Create(_capturePath);
                await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
            }
            catch (Exception ex)
            {
                Console.WriteLine("截图失败：" + ex.Message);
            }
            Close();
        };

        // 页面 → 窗口：同步「有没有未保存的修改」，以及「确认可以关了」
        core.WebMessageReceived += (_, args) =>
        {
            try
            {
                using var doc = System.Text.Json.JsonDocument.Parse(args.WebMessageAsJson);
                var root = doc.RootElement;
                var type = root.TryGetProperty("type", out var t) ? t.GetString() : null;
                if (type == "dirty" && root.TryGetProperty("dirty", out var d))
                {
                    var next = d.ValueKind == System.Text.Json.JsonValueKind.True;
                    if (next != _dirty) AppLog.Write("页面状态：" + (next ? "有未保存的修改" : "已保存"));
                    _dirty = next;
                }
                else if (type == "close")
                {
                    _allowClose = true;
                    Close();
                }
            }
            catch { /* 消息格式不对就忽略 */ }
        };

        core.Navigate(_url);
    }

    /// <summary>关窗时如果还有未保存的修改，先问页面，让页面弹自己的「保存吗？」对话框。</summary>
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        AppLog.Write($"收到关窗请求：未保存={_dirty}，已确认={_allowClose}，原因={e.CloseReason}");
        if (!_allowClose
            && _dirty
            && (e.CloseReason == CloseReason.UserClosing || e.CloseReason == CloseReason.TaskManagerClosing)
            && _view.CoreWebView2 is not null)
        {
            e.Cancel = true;
            AppLog.Write("→ 先请页面弹出「是否保存」对话框");
            try
            {
                _view.CoreWebView2.ExecuteScriptAsync(
                    "window.els && window.els.onCloseRequest && window.els.onCloseRequest();");
            }
            catch { /* 页面没响应就保持窗口开着，避免误丢数据 */ }
            return;
        }
        base.OnFormClosing(e);
    }

    private static string UniquePath(string dir, string name)
    {
        var path = Path.Combine(dir, name);
        if (!File.Exists(path)) return path;
        var stem = Path.GetFileNameWithoutExtension(name);
        var ext = Path.GetExtension(name);
        for (var i = 2; i < 1000; i++)
        {
            path = Path.Combine(dir, $"{stem} ({i}){ext}");
            if (!File.Exists(path)) return path;
        }
        return Path.Combine(dir, $"{stem}-{DateTime.Now:HHmmss}{ext}");
    }
}
