using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;

namespace ListenCraft.Services;

/// <summary>启动辅助：找可用端口、判断是否已有实例、打开浏览器。</summary>
public static class Launcher
{
    public const int PreferredPort = 5178;
    public const string HealthApp = "listencraft";

    /// <summary>
    /// 返回可用端口。若发现本程序已在运行，<paramref name="runningUrl"/> 非空。
    /// 端口被别的程序占用时顺延到 5179…5210。
    /// </summary>
    public static int PickPort(out string? runningUrl)
    {
        runningUrl = null;
        for (var port = PreferredPort; port < PreferredPort + 32; port++)
        {
            if (!IsPortOpen("127.0.0.1", port)) return port;

            var health = ReadHealth(port);
            if (health is not null && health.Contains(HealthApp, StringComparison.Ordinal))
            {
                runningUrl = $"http://127.0.0.1:{port}";
                return port;
            }
        }
        return PreferredPort;
    }

    public static bool IsPortOpen(string host, int port)
    {
        try
        {
            using var client = new TcpClient();
            var task = client.ConnectAsync(host, port);
            return task.Wait(400) && client.Connected;
        }
        catch { return false; }
    }

    private static string? ReadHealth(int port)
    {
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromMilliseconds(900) };
            var text = http.GetStringAsync($"http://127.0.0.1:{port}/api/health").GetAwaiter().GetResult();
            using var doc = JsonDocument.Parse(text);
            return doc.RootElement.TryGetProperty("app", out var app) ? app.GetString() : text;
        }
        catch { return null; }
    }

    public static void OpenBrowser(string url)
    {
        try
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }
        catch
        {
            // 没有默认浏览器（或服务器环境）时忽略，控制台里已打印地址
        }
    }

    public static void Banner(string url, AppPaths paths, int port, bool bundled, bool windowed)
    {
        AppLog.Write("", stamp: false);
        AppLog.Write("  ==============================================", stamp: false);
        AppLog.Write("   听匠   ListenCraft", stamp: false);
        AppLog.Write("   made by haaa4", stamp: false);
        AppLog.Write("  ==============================================", stamp: false);
        AppLog.Write("", stamp: false);
        AppLog.Write("  已启动： " + url);
        AppLog.Write("  窗口模式： " + (windowed ? "独立窗口（关闭窗口即退出）" : "系统浏览器"));
        AppLog.Write("  数据目录： " + paths.DataRoot);
        if (bundled) AppLog.Write("  语音组件： 首次合成时自动解包（只需一次）");
        AppLog.Write("", stamp: false);
        AppLog.Write("  生成语音需要联网。");
        AppLog.Write("", stamp: false);
    }

    /// <summary>让已经在运行的那个实例把窗口叫到前面来；没有窗口则返回 false。</summary>
    public static bool FocusExisting(string url)
    {
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromMilliseconds(2500) };
            var resp = http.PostAsync(url + "/api/window/focus", null).GetAwaiter().GetResult();
            return resp.IsSuccessStatusCode;
        }
        catch { return false; }
    }

    /// <summary>
    /// 双击启动时 Windows 会为程序新建一个控制台窗口；把那个「私有」控制台隐藏掉，
    /// 只留应用窗口。如果是从已有的终端里启动（控制台里还有别的进程），则保留输出。
    /// </summary>
    public static void HidePrivateConsole()
    {
        try
        {
            var hwnd = GetConsoleWindow();
            if (hwnd == IntPtr.Zero) return;
            var buffer = new uint[4];
            var count = GetConsoleProcessList(buffer, (uint)buffer.Length);
            if (count <= 1) ShowWindow(hwnd, 0);
        }
        catch { /* 无所谓 */ }
    }

    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    private static extern IntPtr GetConsoleWindow();

    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    private static extern uint GetConsoleProcessList(uint[] processList, uint processCount);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
