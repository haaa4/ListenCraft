using System.Diagnostics;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using ListenCraft.Services;
using Microsoft.Extensions.FileProviders;

var exeDir = AppContext.BaseDirectory;
var bundled = AppPaths.IsBundled;
// 开发时用项目目录（dotnet run 的当前目录），打包后固定为 exe 所在目录
var contentRoot = bundled ? exeDir : Directory.GetCurrentDirectory();

bool HasFlag(string name) => args.Any(a => a.Equals(name, StringComparison.OrdinalIgnoreCase));
string? ArgValue(string name)
{
    for (var i = 0; i < args.Length - 1; i++)
        if (args[i].Equals(name, StringComparison.OrdinalIgnoreCase)) return args[i + 1];
    return null;
}

var screenshotPath = ArgValue("--screenshot");
var silent = HasFlag("--no-open") || HasFlag("--no-browser");
var forceBrowser = HasFlag("--browser");
var useWindow = screenshotPath is not null
    || (!forceBrowser && !silent && AppWindow.RuntimeAvailable());
var devtools = HasFlag("--devtools");

// 单实例：已有本程序在跑就把它叫到前面来
var port = Launcher.PickPort(out var runningUrl);
if (runningUrl is not null)
{
    // 此时 data 目录还没解析，先只打控制台（GUI 版没有控制台，等于静默退出）
    Console.WriteLine("听匠已经在运行：" + runningUrl);
    if (!silent && !Launcher.FocusExisting(runningUrl)) Launcher.OpenBrowser(runningUrl);
    return;
}

var url = $"http://127.0.0.1:{port}";
var paths = AppPaths.Resolve(contentRoot);
var version = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "1.0.0";

// 打包版是 GUI 程序、没有控制台，日志写到 data\logs\app.log
AppLog.Init(paths.LogFile, console: !bundled);

AppDomain.CurrentDomain.UnhandledException += (_, e) =>
{
    var message = (e.ExceptionObject as Exception)?.Message ?? "未知错误";
    AppLog.Write("出错了：" + message);
    if (bundled)
    {
        try { System.Windows.Forms.MessageBox.Show(message, "听匠 · 出错了"); } catch { }
        return;
    }
    Console.WriteLine();
    Console.WriteLine("出错了：" + message);
    Console.WriteLine("按任意键关闭窗口…");
    try { Console.ReadKey(true); } catch { }
};

var builder = WebApplication.CreateBuilder(new WebApplicationOptions { Args = args, ContentRootPath = contentRoot });
builder.WebHost.UseUrls(url);
builder.Logging.ClearProviders();
builder.Logging.AddSimpleConsole(o => { o.SingleLine = true; o.TimestampFormat = "HH:mm:ss "; });
builder.Logging.AddFilter("Microsoft", LogLevel.Warning);
builder.Logging.AddFilter("System", LogLevel.Warning);
builder.Services.AddSingleton(paths);
builder.Services.AddSingleton<EdgeTtsService>();
builder.Services.AddSingleton<TtsProcessService>();
builder.Services.AddSingleton<TtsCache>();

var app = builder.Build();

var webProvider = paths.CreateWebProvider();
app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = webProvider });
// 本地应用：静态文件一律不让浏览器强缓存，改动后刷新即生效
app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = webProvider,
    OnPrepareResponse = ctx =>
    {
        ctx.Context.Response.Headers["Cache-Control"] = "no-cache, no-store, must-revalidate";
        ctx.Context.Response.Headers["Pragma"] = "no-cache";
    }
});

app.MapGet("/api/health", () => Results.Ok(new
{
    ok = true,
    app = Launcher.HealthApp,
    version,
    port,
    bundled,
    dataRoot = paths.DataRoot,
    logFile = paths.LogFile,
    exportDir = paths.ExportDir,
    time = DateTimeOffset.Now
}));

// 关于界面用：在资源管理器里打开数据目录 / 日志文件
app.MapGet("/api/last-export", () =>
{
    var p = AppWindow.LastExportPath;
    if (string.IsNullOrEmpty(p)) return Results.Ok(new { path = (string?)null, exists = false, bytes = 0L });
    var fi = new FileInfo(p);
    return Results.Ok(new
    {
        path = p,
        name = Path.GetFileName(p),
        exists = fi.Exists,
        bytes = fi.Exists ? fi.Length : 0L
    });
});

app.MapPost("/api/open-dir", (OpenDirRequest req) =>
{
    var kind = (req.Kind ?? "data").Trim().ToLowerInvariant();
    var target = kind switch
    {
        "logs" => paths.LogFile,
        "cache" => paths.CacheDir,
        "assets" => paths.AssetsDir,
        "projects" => Path.Combine(paths.DataRoot, "projects"),
        "exports" => paths.ExportDir,
        _ => paths.DataRoot
    };
    try
    {
        if (File.Exists(target))
            Process.Start(new ProcessStartInfo("explorer.exe", "/select,\"" + target + "\"") { UseShellExecute = true });
        else
        {
            var dir = Directory.Exists(target) ? target : paths.DataRoot;
            Process.Start(new ProcessStartInfo("explorer.exe", "\"" + dir + "\"") { UseShellExecute = true });
            target = dir;
        }
        return Results.Ok(new { path = target });
    }
    catch (Exception ex)
    {
        return Results.Json(new { error = ex.Message }, statusCode: 500);
    }
});

// 导出位置：读取 / 修改（存在 data/settings.json，跟项目无关，全机一份）
app.MapGet("/api/settings", () => Results.Ok(new
{
    exportDir = paths.ExportDir,
    defaultExportDir = paths.DefaultExportDir
}));

app.MapPost("/api/settings", (SettingsSave req) =>
{
    try
    {
        var dir = req.Reset == true ? paths.ResetExportDir() : paths.SetExportDir(req.ExportDir);
        return Results.Ok(new { exportDir = dir });
    }
    catch (Exception ex)
    {
        return Results.Json(new { error = "这个目录用不了：" + ex.Message }, statusCode: 400);
    }
});

// 弹系统的「选择文件夹」对话框（只有独立窗口版能弹；浏览器版返回 browser 让前端提示手填）
app.MapPost("/api/pick-folder", (PickFolderRequest req) =>
{
    if (!AppWindow.TryPickFolder(req?.Initial ?? "", out var picked))
        return Results.Ok(new { ok = false, reason = "browser" });
    return picked is null
        ? Results.Ok(new { ok = false, reason = "cancelled" })
        : Results.Ok(new { ok = true, path = picked });
});

app.MapGet("/api/voices", async (EdgeTtsService tts, CancellationToken ct) =>
{
    var voices = await tts.GetVoicesAsync(ct);
    return Results.Ok(voices.Select(v => new
    {
        shortName = v.ShortName,
        name = v.Name,
        gender = v.Gender,
        locale = v.Locale,
        friendlyName = v.FriendlyName,
        tags = v.VoiceTag?.VoicePersonalities ?? new List<string>(),
        categories = v.VoiceTag?.ContentCategories ?? new List<string>()
    }));
});

app.MapPost("/api/tts", async (TtsRequest req, TtsProcessService tts, TtsCache cache, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(req.Text)) return Results.BadRequest(new { error = "文本为空" });
    if (req.Text.Length > 20000) return Results.BadRequest(new { error = "单段文本过长（上限 20000 字符）" });

    var voice = string.IsNullOrWhiteSpace(req.Voice) ? "en-US-AriaNeural" : req.Voice.Trim();
    var rate = Normalize(req.Rate, "+0%");
    var pitch = Normalize(req.Pitch, "+0Hz");
    var volume = Normalize(req.Volume, "+0%");
    var key = Hash(voice + "\u0001" + rate + "\u0001" + pitch + "\u0001" + volume + "\u0001" + req.Text);

    Exception? lastError = null;
    for (var attempt = 0; attempt < 3; attempt++)
    {
        try
        {
            var bytes = await cache.GetOrCreateAsync(key, () => tts.SynthesizeAsync(req.Text, voice, rate, pitch, volume, ct), ct);
            return Results.File(bytes, "audio/mpeg");
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            lastError = ex;
            app.Logger.LogWarning("语音合成失败（第 {Attempt} 次）：{Voice} / {Text} / {Error}",
                attempt + 1, voice, req.Text.Length > 40 ? req.Text[..40] : req.Text, ex.Message);
            if (attempt < 2) await Task.Delay(250 * (attempt + 1), ct);
        }
    }
    return Results.Json(new { error = lastError?.Message ?? "语音合成失败" }, statusCode: 500);
});

app.MapGet("/api/cache", (TtsCache cache) => Results.Ok(cache.Stats()));

app.MapDelete("/api/cache", (TtsCache cache) => { cache.Clear(); return Results.Ok(new { ok = true }); });

/* ---------------- 收尾清理：上次编码中断留下的 .part ---------------- */

try
{
    var exportDir = paths.ExportDir;
    if (Directory.Exists(exportDir))
    {
        foreach (var stale in Directory.EnumerateFiles(exportDir, "*.part"))
        {
            try
            {
                if (DateTime.Now - File.GetLastWriteTime(stale) > TimeSpan.FromHours(1)) File.Delete(stale);
            }
            catch { /* 被占用就跳过 */ }
        }
    }
}
catch { /* 目录不可用时忽略 */ }

/* ---------------- 自定义音频素材（提示音 / 插入的音频片段） ---------------- */

var assetsDir = paths.AssetsDir;

// 内置素材：随程序分发的音频（默认提示音「叮咚」、自带背景音乐）。id 由内容哈希生成，与上传逻辑一致，
// 所以同一份文件在任何机器上 id 都相同，前端默认设置可以直接引用。
foreach (var (resource, display, ext) in BuiltinAssets.All)
{
    try
    {
        using var stream = typeof(Program).Assembly.GetManifestResourceStream(resource);
        if (stream is null) continue;
        using var buffer = new MemoryStream();
        await stream.CopyToAsync(buffer, CancellationToken.None);
        var bytes = buffer.ToArray();
        var id = Convert.ToHexString(SHA256.HashData(bytes))[..20].ToLowerInvariant();
        var file = Path.Combine(assetsDir, id + ext);
        if (!File.Exists(file)) await File.WriteAllBytesAsync(file, bytes);
        var metaFile = Path.Combine(assetsDir, id + ".json");
        // 侧车文件每次都按内置名重写：同一份内容可能被用户以别的文件名上传过，这里统一成「（自带）xxx」
        await File.WriteAllTextAsync(metaFile, JsonSerializer.Serialize(new AssetMeta(id, display, ext, bytes.LongLength)));
    }
    catch (Exception ex)
    {
        app.Logger.LogWarning(ex, "内置素材 {Resource} 释放失败", resource);
    }
}

app.MapPost("/api/audio", async (HttpRequest request, CancellationToken ct) =>
{
    if (!request.HasFormContentType) return Results.BadRequest(new { error = "需要 multipart/form-data 上传" });
    var form = await request.ReadFormAsync(ct);
    var file = form.Files.GetFile("file");
    if (file is null || file.Length == 0) return Results.BadRequest(new { error = "没有收到音频文件" });
    if (file.Length > 80L * 1024 * 1024) return Results.BadRequest(new { error = "文件太大（上限 80 MB）" });

    var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
    if (!AudioAssets.Types.ContainsKey(ext)) return Results.BadRequest(new { error = "不支持的音频格式：" + ext + "（支持 mp3/wav/m4a/ogg/flac/aac/webm）" });

    var tmp = Path.Combine(assetsDir, "tmp-" + Guid.NewGuid().ToString("N") + ext);
    await using (var fs = File.Create(tmp)) await file.CopyToAsync(fs, ct);

    string id;
    await using (var fs = File.OpenRead(tmp))
    {
        var hash = await SHA256.HashDataAsync(fs, ct);
        id = Convert.ToHexString(hash)[..20].ToLowerInvariant();
    }
    var target = Path.Combine(assetsDir, id + ext);
    if (File.Exists(target)) File.Delete(tmp); else File.Move(tmp, target);

    var name = Path.GetFileName(file.FileName).Trim();
    var meta = new AssetMeta(id, name, ext, file.Length);
    await File.WriteAllTextAsync(Path.Combine(assetsDir, id + ".json"), JsonSerializer.Serialize(meta), ct);

    return Results.Ok(new { id, name, url = "/api/audio/" + id, bytes = file.Length, contentType = AudioAssets.Types[ext] });
});

app.MapGet("/api/audio", () =>
{
    var list = new List<AssetMeta>();
    foreach (var f in Directory.EnumerateFiles(assetsDir, "*.json"))
    {
        try
        {
            var meta = JsonSerializer.Deserialize<AssetMeta>(File.ReadAllText(f));
            if (meta is not null && File.Exists(Path.Combine(assetsDir, meta.Id + meta.Ext))) list.Add(meta);
        }
        catch { /* 忽略损坏的侧车文件 */ }
    }
    return Results.Ok(list.OrderByDescending(a => a.Bytes).Select(a => new { a.Id, a.Name, a.Ext, a.Bytes, url = "/api/audio/" + a.Id }));
});

app.MapGet("/api/audio/{id}", (string id) =>
{
    if (id.Length is < 8 or > 40 || !id.All(char.IsAsciiHexDigitLower)) return Results.BadRequest(new { error = "无效的音频 ID" });
    foreach (var (ext, mime) in AudioAssets.Types)
    {
        var path = Path.Combine(assetsDir, id + ext);
        if (File.Exists(path)) return Results.File(path, mime, enableRangeProcessing: true);
    }
    return Results.NotFound(new { error = "音频不存在" });
});

/* ---------------- 项目库：把试卷存成 .json 文件，主页里可以直接打开 ---------------- */

var projectsDir = Path.Combine(paths.DataRoot, "projects");
Directory.CreateDirectory(projectsDir);

app.MapGet("/api/projects", () =>
{
    var items = new List<ProjectInfo>();
    foreach (var file in Directory.EnumerateFiles(projectsDir, "*.json"))
    {
        try
        {
            var info = new FileInfo(file);
            var name = Path.GetFileNameWithoutExtension(file);
            var title = name;
            var sections = 0;
            using (var doc = JsonDocument.Parse(File.ReadAllText(file)))
            {
                var root = doc.RootElement;
                if (root.TryGetProperty("title", out var t) && t.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(t.GetString()))
                    title = t.GetString()!;
                if (root.TryGetProperty("sections", out var s) && s.ValueKind == JsonValueKind.Array)
                    sections = s.GetArrayLength();
            }
            items.Add(new ProjectInfo(name, info.Name, title, sections, info.LastWriteTime, info.Length));
        }
        catch { /* 损坏的文件直接跳过 */ }
    }

    return Results.Ok(new
    {
        dir = projectsDir,
        items = items
            .OrderByDescending(p => p.Modified)
            .Select(p => new { p.Name, p.File, p.Title, p.Sections, p.Modified, p.Bytes, path = Path.Combine(projectsDir, p.File) })
    });
});

app.MapPost("/api/projects", async (ProjectSave body, CancellationToken ct) =>
{
    var name = ProjectStore.CleanName(body.Name);
    if (name.Length == 0) return Results.BadRequest(new { error = "项目名不能为空" });
    if (string.IsNullOrWhiteSpace(body.Json)) return Results.BadRequest(new { error = "项目内容为空" });
    if (body.Json.Length > 20 * 1024 * 1024) return Results.BadRequest(new { error = "项目文件过大（上限 20 MB）" });

    var path = Path.Combine(projectsDir, name + ".json");
    var tmp = path + ".tmp";
    await File.WriteAllTextAsync(tmp, body.Json, new UTF8Encoding(false), ct);
    File.Move(tmp, path, true);

    return Results.Ok(new { name, path, modified = new FileInfo(path).LastWriteTime });
});

app.MapGet("/api/projects/{name}", (string name) =>
{
    var clean = ProjectStore.CleanName(name);
    if (clean.Length == 0) return Results.BadRequest(new { error = "项目名无效" });
    var path = Path.Combine(projectsDir, clean + ".json");
    if (!File.Exists(path)) return Results.NotFound(new { error = "项目不存在：" + clean });
    return Results.File(path, "application/json; charset=utf-8", clean + ".json");
});

app.MapDelete("/api/projects/{name}", (string name) =>
{
    var clean = ProjectStore.CleanName(name);
    if (clean.Length == 0) return Results.BadRequest(new { error = "项目名无效" });
    var path = Path.Combine(projectsDir, clean + ".json");
    if (!File.Exists(path)) return Results.NotFound(new { error = "项目不存在" });
    File.Delete(path);
    return Results.Ok(new { ok = true });
});

// 在资源管理器里定位项目文件（窗口版用得上）
app.MapPost("/api/projects/reveal", (ProjectReveal body) =>
{
    var clean = ProjectStore.CleanName(body.Name ?? "");
    var file = clean.Length == 0 ? null : Path.Combine(projectsDir, clean + ".json");
    try
    {
        var start = file is not null && File.Exists(file)
            ? new ProcessStartInfo("explorer.exe", $"/select,\"{file}\"") { UseShellExecute = true }
            : new ProcessStartInfo("explorer.exe", $"\"{projectsDir}\"") { UseShellExecute = true };
        Process.Start(start);
        return Results.Ok(new { ok = true, dir = projectsDir, path = file ?? projectsDir });
    }
    catch (Exception ex)
    {
        return Results.Json(new { error = ex.Message }, statusCode: 500);
    }
});

// 前端是单页应用：找不到的路径一律回 index.html（打包后 index.html 在内嵌资源里）
app.MapFallback(async (HttpContext ctx) =>
{
    if (ctx.Request.Path.StartsWithSegments("/api"))
    {
        ctx.Response.StatusCode = StatusCodes.Status404NotFound;
        await ctx.Response.WriteAsJsonAsync(new { error = "接口不存在" });
        return;
    }

    var file = webProvider.GetFileInfo("index.html");
    if (!file.Exists)
    {
        ctx.Response.StatusCode = StatusCodes.Status404NotFound;
        await ctx.Response.WriteAsync("找不到 index.html");
        return;
    }

    ctx.Response.ContentType = "text/html; charset=utf-8";
    ctx.Response.Headers["Cache-Control"] = "no-cache, no-store, must-revalidate";
    using var stream = file.CreateReadStream();
    await stream.CopyToAsync(ctx.Response.Body, ctx.RequestAborted);
});

// 已有实例：第二次双击 exe 时把窗口叫到前面来（浏览器模式返回 404，调用方会退回开浏览器）
app.MapPost("/api/window/focus", () =>
    AppWindow.TryFocusCurrent() ? Results.Ok(new { ok = true }) : Results.NotFound());

Launcher.Banner(url, paths, port, bundled, useWindow);

await app.StartAsync();

if (useWindow)
{
    var uiThread = new Thread(() =>
    {
        try
        {
            Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using var window = new AppWindow(url, paths, devtools, screenshotPath);
            window.FormClosed += (_, _) => app.Lifetime.StopApplication();
            Application.Run(window);
        }
        catch (Exception ex)
        {
            AppLog.Write("窗口启动失败：" + ex.Message);
            AppLog.Write("改用系统浏览器打开：" + url);
            Launcher.OpenBrowser(url);
        }
        finally
        {
            if (screenshotPath is not null) app.Lifetime.StopApplication();
        }
    })
    {
        IsBackground = true,
        Name = "ui"
    };
    uiThread.SetApartmentState(ApartmentState.STA);
    uiThread.Start();
    Launcher.HidePrivateConsole();
}
else if (!silent)
{
    app.Lifetime.ApplicationStarted.Register(() => Launcher.OpenBrowser(url));
}

await app.WaitForShutdownAsync();

static string Normalize(string? value, string fallback)
{
    value = (value ?? "").Trim();
    return value.Length == 0 ? fallback : value;
}

static string Hash(string value)
    => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)))[..24].ToLowerInvariant();

public sealed record TtsRequest(string Text, string? Voice, string? Rate, string? Pitch, string? Volume);

public sealed record AssetMeta(string Id, string Name, string Ext, long Bytes);

public sealed record ProjectSave(string Name, string? Json);

public sealed record ProjectReveal(string? Name);

public sealed record OpenDirRequest(string? Kind);
public sealed record SettingsSave(string? ExportDir, bool? Reset);
public sealed record PickFolderRequest(string? Initial);

public sealed record ProjectInfo(string Name, string File, string Title, int Sections, DateTime Modified, long Bytes);

public static class ProjectStore
{
    /// <summary>把用户输入的项目名压成一个安全的文件名（去掉非法字符、首尾的点与空格）。</summary>
    public static string CleanName(string? name)
    {
        name = (name ?? "").Trim();
        if (name.Length == 0) return "";
        foreach (var c in Path.GetInvalidFileNameChars()) name = name.Replace(c, ' ');
        name = name.Replace('\\', ' ').Replace('/', ' ').Trim();
        name = name.Trim('.', ' ');
        while (name.Contains("  ")) name = name.Replace("  ", " ");
        if (name.Length > 80) name = name[..80].Trim();
        return name;
    }
}

public static class AudioAssets
{
    public static readonly Dictionary<string, string> Types = new(StringComparer.OrdinalIgnoreCase)
    {
        [".mp3"] = "audio/mpeg",
        [".wav"] = "audio/wav",
        [".m4a"] = "audio/mp4",
        [".ogg"] = "audio/ogg",
        [".flac"] = "audio/flac",
        [".aac"] = "audio/aac",
        [".webm"] = "audio/webm"
    };
}

/// <summary>随程序一起分发、启动时释放到素材目录的内置音频（资源名, 显示名, 扩展名）。</summary>
public static class BuiltinAssets
{
    public static readonly (string Resource, string Display, string Ext)[] All =
    {
        ("builtin/dingdong.mp3", "（自带）叮咚.mp3", ".mp3"),
        ("builtin/schubert.mp3", "（自带）海琼斯小夜曲 —— 舒伯特.mp3", ".mp3")
    };
}

