using System.IO.Compression;
using System.Reflection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.FileProviders.Embedded;

namespace ListenCraft.Services;

/// <summary>
/// 解析各类资源的落盘位置。开发时全部落在项目目录；打包成单文件 exe 后
/// 落到 %LOCALAPPDATA%\ListenCraft，避免往程序目录写东西（Program Files 无权限）。
/// </summary>
public sealed class AppPaths
{
    public const string ProductName = "听匠";
    public const string ProductNameEn = "ListenCraft";
    public const string FolderName = "ListenCraft";

    /// <summary>改名前的数据目录名，启动时自动迁移过来。</summary>
    public const string LegacyFolderName = "EnglishListeningStudio";

    public string Root { get; }
    public string DataRoot { get; }
    public string LocalRoot { get; }
    public string WebRoot { get; }

    /// <summary>true = 单文件打包版（网页资源与语音组件都内嵌在 exe 里）。</summary>
    public static bool IsBundled =>
#if BUNDLE_WEB
        true;
#else
        false;
#endif

    private AppPaths(string root, string dataRoot, string localRoot, string webRoot)
    {
        Root = root;
        DataRoot = dataRoot;
        LocalRoot = localRoot;
        WebRoot = webRoot;
    }

    public string AssetsDir => Path.Combine(DataRoot, "assets");
    public string CacheDir => Path.Combine(DataRoot, "cache");
    public string TempDir => Path.Combine(DataRoot, "tmp");
    public string LogsDir => Path.Combine(DataRoot, "logs");
    public string LogFile => Path.Combine(LogsDir, "app.log");

    /// <summary>
    /// 导出文件（MP3 / WAV / 文本稿 / 试卷）的落地目录。
    /// 默认是「下载\听匠」；用户可以在界面里改成任意目录，设置存在 data/settings.json。
    /// </summary>
    public string ExportDir => string.IsNullOrWhiteSpace(_exportDir) ? DefaultExportDir : _exportDir;

    /// <summary>默认导出目录：用户的「下载\听匠」；没有 Downloads 时退回数据目录。</summary>
    public string DefaultExportDir
    {
        get
        {
            var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            return string.IsNullOrWhiteSpace(home)
                ? Path.Combine(DataRoot, "exports")
                : Path.Combine(home, "Downloads", ProductName);
        }
    }

    private string _exportDir = "";

    public string SettingsFile => Path.Combine(DataRoot, "settings.json");

    /// <summary>设置导出目录（会自动创建）。返回实际使用的目录。</summary>
    public string SetExportDir(string? dir)
    {
        var target = (dir ?? "").Trim().Trim('"');
        if (string.IsNullOrWhiteSpace(target)) target = DefaultExportDir;
        target = Path.GetFullPath(target);
        Directory.CreateDirectory(target);
        // 真写一个临时文件，确认目录可写，避免到导出时才失败
        var probe = Path.Combine(target, ".listen-craft-write-test");
        File.WriteAllText(probe, "ok");
        File.Delete(probe);
        _exportDir = target;
        SaveSettings();
        return _exportDir;
    }

    /// <summary>重置为默认导出目录。</summary>
    public string ResetExportDir()
    {
        _exportDir = "";
        SaveSettings();
        Directory.CreateDirectory(ExportDir);
        return ExportDir;
    }

    private void SaveSettings()
    {
        try
        {
            Directory.CreateDirectory(DataRoot);
            var json = System.Text.Json.JsonSerializer.Serialize(new { exportDir = _exportDir },
                new System.Text.Json.JsonSerializerOptions { WriteIndented = true });
            File.WriteAllText(SettingsFile, json);
        }
        catch { /* 设置写不进去不影响使用 */ }
    }

    private void LoadSettings()
    {
        try
        {
            if (!File.Exists(SettingsFile)) return;
            using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(SettingsFile));
            if (doc.RootElement.TryGetProperty("exportDir", out var v) && v.ValueKind == System.Text.Json.JsonValueKind.String)
                _exportDir = (v.GetString() ?? "").Trim();
        }
        catch { _exportDir = ""; }
    }

    /// <summary>
    /// <paramref name="contentRoot"/> 是网页与数据所在的根目录：
    /// 开发时是项目目录，打包后是 exe 所在目录。
    /// </summary>
    public static AppPaths Resolve(string contentRoot)
    {
        var webRoot = Path.Combine(contentRoot, "wwwroot");
        var localRoot = ResolveLocalRoot();

        // 1) 显式指定  2) 程序目录旁的 data（绿色版 / 开发）  3) 用户数据目录
        var fromEnv = Environment.GetEnvironmentVariable("LISTENCRAFT_DATA")
                      ?? Environment.GetEnvironmentVariable("ELS_DATA");
        string dataRoot;
        if (!string.IsNullOrWhiteSpace(fromEnv))
            dataRoot = Path.GetFullPath(fromEnv);
        else if (Directory.Exists(Path.Combine(contentRoot, "data")))
            dataRoot = Path.Combine(contentRoot, "data");
        else
            dataRoot = Path.Combine(localRoot, "data");

        foreach (var dir in new[] { dataRoot, Path.Combine(dataRoot, "assets"), Path.Combine(dataRoot, "cache"), Path.Combine(dataRoot, "tmp") })
            Directory.CreateDirectory(dir);

        if (!Directory.Exists(localRoot)) Directory.CreateDirectory(localRoot);

        var paths = new AppPaths(contentRoot, dataRoot, localRoot, webRoot);
        paths.LoadSettings();
        return paths;
    }

    /// <summary>
    /// 用户数据目录：%LOCALAPPDATA%\ListenCraft。
    /// 首次运行新版本时，如果旧目录（改名前的 EnglishListeningStudio）还在、新目录还没有，
    /// 就整体搬过来，老用户的项目库、缓存、素材都不会丢；搬家失败则原地继续用旧目录。
    /// </summary>
    private static string ResolveLocalRoot()
    {
        var baseDir = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var target = Path.Combine(baseDir, FolderName);
        var legacy = Path.Combine(baseDir, LegacyFolderName);

        if (Directory.Exists(target) || !Directory.Exists(legacy)) return target;

        try
        {
            Directory.Move(legacy, target);
            return target;
        }
        catch (Exception)
        {
            // 旧版本还在运行、或权限不足：不冒险，继续用旧目录
            return legacy;
        }
    }

    /// <summary>网页资源：开发时读 wwwroot 目录，打包后从程序集内嵌资源读。</summary>
    public IFileProvider CreateWebProvider()
    {
#if BUNDLE_WEB
        return new ManifestEmbeddedFileProvider(Assembly.GetExecutingAssembly(), "wwwroot");
#else
        return new PhysicalFileProvider(WebRoot);
#endif
    }

    /// <summary>找语音合成组件；打包版第一次调用时把它从内嵌 zip 解到本地缓存目录。</summary>
    public string EnsureWorker()
    {
        var direct = new[]
        {
            Path.Combine(Root, "tools", "edge-tts-worker", "edge-tts-worker.exe"),
            Path.Combine(Root, "tools", "dist", "edge-tts-worker", "edge-tts-worker.exe"),
            Path.Combine(AppContext.BaseDirectory, "tools", "edge-tts-worker", "edge-tts-worker.exe"),
            Path.Combine(AppContext.BaseDirectory, "tools", "dist", "edge-tts-worker", "edge-tts-worker.exe")
        };
        foreach (var candidate in direct)
            if (File.Exists(candidate)) return candidate;

        var version = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "1.0.0";
        var target = Path.Combine(LocalRoot, "worker", version);
        var exe = Path.Combine(target, "edge-tts-worker.exe");

        lock (_extractGate)
        {
            if (File.Exists(exe) && File.Exists(Path.Combine(target, ".ready"))) return exe;

            var asm = Assembly.GetExecutingAssembly();
            using var stream = asm.GetManifestResourceStream("worker.zip")
                ?? throw new FileNotFoundException(
                    "程序内没有找到语音合成组件（worker.zip）。若在源码目录运行，请先构建 tools/dist/edge-tts-worker。");

            if (!Directory.Exists(target))
            {
                var staging = target + "-" + Guid.NewGuid().ToString("N")[..6];
                Directory.CreateDirectory(staging);
                ZipFile.ExtractToDirectory(stream, staging);
                // 压缩包顶层就是 edge-tts-worker 目录里的内容
                try { Directory.Move(staging, target); }
                catch (IOException)
                {
                    try { Directory.Delete(staging, true); } catch { }
                }
            }
            File.WriteAllText(Path.Combine(target, ".ready"), DateTimeOffset.Now.ToString("O"));
            if (!File.Exists(exe)) throw new FileNotFoundException("语音合成组件解包失败：" + exe);
            return exe;
        }
    }

    private static readonly object _extractGate = new();
}
