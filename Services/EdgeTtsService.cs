using System.Text.Json;

namespace ListenCraft.Services;

/// <summary>Fetches the Edge TTS voice catalog (falls back to a built-in list offline).</summary>
public sealed class EdgeTtsService
{
    private const string TrustedClientToken = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
    private const string ChromiumVersion = "143.0.3650.75";
    private const string ChromiumMajor = "143";
    private const string VoicesUrl = "https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=" + TrustedClientToken;

    private readonly ILogger<EdgeTtsService> _logger;
    private readonly string _cacheFile;
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(20) };
    private static List<TtsVoice>? _cached;
    private static int _refreshing;

    public EdgeTtsService(ILogger<EdgeTtsService> logger, AppPaths paths)
    {
        _logger = logger;
        _cacheFile = Path.Combine(paths.CacheDir, "voices.json");
    }

    public async Task<List<TtsVoice>> GetVoicesAsync(CancellationToken ct)
    {
        if (_cached is { Count: > 0 }) return _cached;

        // 先用上次落盘的音色表，启动时不必等网络（首帧就有完整音色名）
        if (TryLoadFromDisk() is { Count: > 0 } saved)
        {
            _cached = saved;
            _ = Task.Run(() => RefreshAsync(CancellationToken.None));
            return saved;
        }

        var fetched = await FetchAsync(ct);
        if (fetched is { Count: > 0 }) return fetched;
        return FallbackVoices();
    }

    private List<TtsVoice>? TryLoadFromDisk()
    {
        try
        {
            if (!File.Exists(_cacheFile)) return null;
            var json = File.ReadAllText(_cacheFile);
            var voices = JsonSerializer.Deserialize<List<TtsVoice>>(json, new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            if (voices is { Count: > 0 }) return voices;
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "读取音色缓存失败");
        }
        return null;
    }

    /// <summary>后台静默刷新磁盘上的音色表（失败就算了，界面上有旧表可用）。</summary>
    private async Task RefreshAsync(CancellationToken ct)
    {
        if (Interlocked.Exchange(ref _refreshing, 1) == 1) return;
        try
        {
            try
            {
                if (File.Exists(_cacheFile) && DateTime.UtcNow - File.GetLastWriteTimeUtc(_cacheFile) < TimeSpan.FromDays(7))
                    return;
            }
            catch { }

            var voices = await FetchAsync(ct, quiet: true);
            if (voices is { Count: > 0 }) _cached = voices;
        }
        finally
        {
            Interlocked.Exchange(ref _refreshing, 0);
        }
    }

    private async Task<List<TtsVoice>?> FetchAsync(CancellationToken ct, bool quiet = false)
    {
        for (var attempt = 1; attempt <= 2; attempt++)
        {
            try
            {
                using var req = new HttpRequestMessage(HttpMethod.Get, VoicesUrl);
                foreach (var (key, value) in BuildHeaders())
                    req.Headers.TryAddWithoutValidation(key, value);
                using var resp = await Http.SendAsync(req, ct);
                resp.EnsureSuccessStatusCode();
                await using var stream = await resp.Content.ReadAsStreamAsync(ct);
                var voices = await JsonSerializer.DeserializeAsync<List<TtsVoice>>(stream,
                    new JsonSerializerOptions { PropertyNameCaseInsensitive = true }, ct);
                if (voices is { Count: > 0 })
                {
                    _cached = voices;
                    SaveToDisk(voices);
                    return voices;
                }
            }
            catch (Exception ex) when (attempt == 1 && !ct.IsCancellationRequested)
            {
                _logger.LogDebug(ex, "获取音色列表失败，正在重试");
                await Task.Delay(400, CancellationToken.None);
            }
            catch (Exception ex)
            {
                if (!quiet) _logger.LogWarning(ex, "无法从 Edge 获取音色列表，使用内置列表");
                return null;
            }
        }
        return null;
    }

    private void SaveToDisk(List<TtsVoice> voices)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_cacheFile)!);
            File.WriteAllText(_cacheFile, JsonSerializer.Serialize(voices));
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "写入音色缓存失败");
        }
    }

    private static (string, string)[] BuildHeaders() => new[]
    {
        ("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + ChromiumMajor + ".0.0.0 Safari/537.36 Edg/" + ChromiumMajor + ".0.0.0"),
        ("Accept-Encoding", "gzip, deflate, br"),
        ("Accept-Language", "en-US,en;q=0.9"),
        ("Authority", "speech.platform.bing.com"),
        ("Sec-CH-UA", "\" Not;A Brand\";v=\"99\", \"Microsoft Edge\";v=\"" + ChromiumMajor + "\", \"Chromium\";v=\"" + ChromiumMajor + "\""),
        ("Sec-CH-UA-Mobile", "?0"),
        ("Accept", "*/*"),
        ("Sec-Fetch-Site", "none"),
        ("Sec-Fetch-Mode", "cors"),
        ("Sec-Fetch-Dest", "empty"),
        ("Sec-MS-GEC-Version", "2-" + ChromiumVersion)
    };

    private static List<TtsVoice> FallbackVoices()
    {
        var list = new List<TtsVoice>();
        void Add(string shortName, string locale, string gender, string friendly)
            => list.Add(new TtsVoice { ShortName = shortName, Name = "Microsoft " + shortName.Split('-').Last(), Locale = locale, Gender = gender, FriendlyName = friendly });

        Add("en-US-AriaNeural", "en-US", "Female", "Aria（美音·女）");
        Add("en-US-GuyNeural", "en-US", "Male", "Guy（美音·男）");
        Add("en-US-JennyNeural", "en-US", "Female", "Jenny（美音·女）");
        Add("en-US-ChristopherNeural", "en-US", "Male", "Christopher（美音·男）");
        Add("en-US-EricNeural", "en-US", "Male", "Eric（美音·男）");
        Add("en-US-MichelleNeural", "en-US", "Female", "Michelle（美音·女）");
        Add("en-US-RogerNeural", "en-US", "Male", "Roger（美音·男）");
        Add("en-US-SteffanNeural", "en-US", "Male", "Steffan（美音·男）");
        Add("en-US-AndrewNeural", "en-US", "Male", "Andrew（美音·男）");
        Add("en-US-EmmaNeural", "en-US", "Female", "Emma（美音·女）");
        Add("en-US-BrianNeural", "en-US", "Male", "Brian（美音·男）");
        Add("en-US-AvaNeural", "en-US", "Female", "Ava（美音·女）");
        Add("en-GB-RyanNeural", "en-GB", "Male", "Ryan（英音·男）");
        Add("en-GB-SoniaNeural", "en-GB", "Female", "Sonia（英音·女）");
        Add("en-GB-LibbyNeural", "en-GB", "Female", "Libby（英音·女）");
        Add("en-GB-ThomasNeural", "en-GB", "Male", "Thomas（英音·男）");
        Add("en-AU-NatashaNeural", "en-AU", "Female", "Natasha（澳音·女）");
        Add("en-AU-WilliamNeural", "en-AU", "Male", "William（澳音·男）");
        Add("en-CA-ClaraNeural", "en-CA", "Female", "Clara（加音·女）");
        Add("en-CA-LiamNeural", "en-CA", "Male", "Liam（加音·男）");
        Add("en-IN-NeerjaNeural", "en-IN", "Female", "Neerja（印度音·女）");
        Add("en-IN-PrabhatNeural", "en-IN", "Male", "Prabhat（印度音·男）");
        Add("zh-CN-XiaoxiaoNeural", "zh-CN", "Female", "晓晓（中文·女）");
        Add("zh-CN-YunxiNeural", "zh-CN", "Male", "云希（中文·男）");
        Add("zh-CN-YunyangNeural", "zh-CN", "Male", "云扬（中文·男）");
        Add("zh-CN-XiaoyiNeural", "zh-CN", "Female", "晓伊（中文·女）");
        Add("zh-TW-HsiaoChenNeural", "zh-TW", "Female", "曉臻（台湾·女）");
        return list;
    }
}

public sealed class TtsVoice
{
    public string Name { get; set; } = "";
    public string ShortName { get; set; } = "";
    public string Gender { get; set; } = "";
    public string Locale { get; set; } = "";
    public string FriendlyName { get; set; } = "";
    public VoiceTag? VoiceTag { get; set; }
}

public sealed class VoiceTag
{
    public List<string>? ContentCategories { get; set; }
    public List<string>? VoicePersonalities { get; set; }
}
