using System.Security.Cryptography;
using System.Text;

namespace ListenCraft.Services;

/// <summary>Disk cache for synthesized MP3 chunks, keyed by text + voice + prosody.</summary>
public sealed class TtsCache
{
    private readonly string _root;
    private readonly ILogger<TtsCache> _logger;

    public TtsCache(AppPaths paths, ILogger<TtsCache> logger)
    {
        _logger = logger;
        _root = paths.CacheDir;
        Directory.CreateDirectory(_root);
    }

    public async Task<byte[]> GetOrCreateAsync(string key, Func<Task<byte[]>> factory, CancellationToken ct)
    {
        var path = Path.Combine(_root, key + ".mp3");
        if (File.Exists(path))
        {
            try
            {
                var cached = await File.ReadAllBytesAsync(path, ct);
                if (cached.Length > 0) return cached;
            }
            catch (IOException) { /* fall through and rebuild */ }
        }

        var bytes = await factory();
        if (bytes.Length > 0)
        {
            var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                await File.WriteAllBytesAsync(temp, bytes, ct);
                File.Move(temp, path, true);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "写入 TTS 缓存失败");
                try { File.Delete(temp); } catch { }
            }
        }
        return bytes;
    }

    public object Stats()
    {
        var files = Directory.Exists(_root) ? Directory.GetFiles(_root, "*.mp3") : Array.Empty<string>();
        long size = 0;
        foreach (var f in files)
        {
            try { size += new FileInfo(f).Length; } catch { }
        }
        return new { count = files.Length, megabytes = Math.Round(size / 1024.0 / 1024.0, 1) };
    }

    public void Clear()
    {
        if (!Directory.Exists(_root)) return;
        foreach (var f in Directory.GetFiles(_root, "*.mp3"))
        {
            try { File.Delete(f); } catch { }
        }
    }
}
