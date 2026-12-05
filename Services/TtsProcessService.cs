using System.Collections.Concurrent;
using System.Diagnostics;
using System.Text;
using System.Text.Json;

namespace ListenCraft.Services;

/// <summary>
/// Owns the bundled Edge TTS worker process (a self-contained Python build that
/// speaks a simple JSON-lines protocol on stdin/stdout).
/// </summary>
public sealed class TtsProcessService : IAsyncDisposable
{
    private readonly ILogger<TtsProcessService> _logger;
    private readonly AppPaths _paths;
    private readonly object _gate = new();
    private readonly object _writeGate = new();
    private readonly ConcurrentDictionary<string, TaskCompletionSource<WorkerReply>> _pending = new();
    private Process? _process;
    private string _tempDir = "";
    private int _counter;

    public TtsProcessService(ILogger<TtsProcessService> logger, AppPaths paths)
    {
        _logger = logger;
        _paths = paths;
    }

    public async Task<byte[]> SynthesizeAsync(string text, string voice, string rate, string pitch, string volume, CancellationToken ct)
    {
        text = (text ?? "").Trim();
        if (text.Length == 0) return Array.Empty<byte>();

        var id = Interlocked.Increment(ref _counter).ToString() + "-" + Guid.NewGuid().ToString("N")[..8];
        var outPath = Path.Combine(GetTempDir(), id + ".mp3");
        var tcs = new TaskCompletionSource<WorkerReply>(TaskCreationOptions.RunContinuationsAsynchronously);
        _pending[id] = tcs;

        try
        {
            var payload = JsonSerializer.Serialize(new
            {
                id,
                text,
                voice,
                rate,
                pitch,
                volume,
                @out = outPath
            });

            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(120));

            await SendAsync(payload, timeout.Token);
            await using var reg = timeout.Token.Register(() => tcs.TrySetException(new TimeoutException("语音合成超时（120 秒）")));

            var reply = await tcs.Task;
            if (!reply.Ok) throw new InvalidOperationException("语音合成失败: " + reply.Error);
            var bytes = await File.ReadAllBytesAsync(outPath, ct);
            if (bytes.Length == 0) throw new InvalidOperationException("语音服务返回了空音频");
            return bytes;
        }
        finally
        {
            _pending.TryRemove(id, out _);
            try { File.Delete(outPath); } catch { }
        }
    }

    private string GetTempDir()
    {
        if (_tempDir.Length > 0) return _tempDir;
        _tempDir = _paths.TempDir;
        Directory.CreateDirectory(_tempDir);
        return _tempDir;
    }

    private async Task SendAsync(string line, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        EnsureStarted();
        var process = _process ?? throw new InvalidOperationException("语音服务未启动");
        try
        {
            lock (_writeGate)
            {
                process.StandardInput.WriteLine(line);
                process.StandardInput.Flush();
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "写入语音服务失败，尝试重启");
            StopProcess();
            EnsureStarted();
            process = _process!;
            lock (_writeGate)
            {
                process.StandardInput.WriteLine(line);
                process.StandardInput.Flush();
            }
        }
        await Task.CompletedTask;
    }

    private void EnsureStarted()
    {
        lock (_gate)
        {
            if (_process is { HasExited: false }) return;

            var exe = ResolveWorkerPath();
            var startInfo = new ProcessStartInfo
            {
                FileName = exe,
                WorkingDirectory = Path.GetDirectoryName(exe)!,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardInputEncoding = new UTF8Encoding(false),
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            };

            var process = new Process { StartInfo = startInfo, EnableRaisingEvents = true };
            process.OutputDataReceived += (_, e) => { if (e.Data is not null) HandleLine(e.Data); };
            process.ErrorDataReceived += (_, e) =>
            {
                if (!string.IsNullOrWhiteSpace(e.Data)) _logger.LogInformation("tts: {Line}", e.Data);
            };
            process.Exited += (_, _) =>
            {
                _logger.LogWarning("语音服务进程已退出（代码 {Code}）", process.ExitCode);
                foreach (var kv in _pending)
                    kv.Value.TrySetException(new InvalidOperationException("语音服务进程异常退出"));
            };

            process.Start();
            process.BeginOutputReadLine();
            process.BeginErrorReadLine();
            _process = process;
            _logger.LogInformation("语音服务已启动: {Path}", exe);
        }
    }

    private string ResolveWorkerPath() => _paths.EnsureWorker();

    private void HandleLine(string line)
    {
        line = line.Trim();
        if (line.Length == 0 || line[0] != '{') return;
        try
        {
            using var doc = JsonDocument.Parse(line);
            var root = doc.RootElement;
            var id = root.TryGetProperty("id", out var idProp) ? idProp.GetString() : null;
            if (string.IsNullOrEmpty(id) || !_pending.TryGetValue(id, out var tcs)) return;
            var ok = root.TryGetProperty("ok", out var okProp) && okProp.ValueKind == JsonValueKind.True;
            var error = root.TryGetProperty("error", out var errProp) ? errProp.GetString() ?? "" : "";
            tcs.TrySetResult(new WorkerReply(ok, error));
        }
        catch (JsonException ex)
        {
            _logger.LogWarning(ex, "无法解析语音服务输出: {Line}", line);
        }
    }

    private void StopProcess()
    {
        lock (_gate)
        {
            try
            {
                if (_process is { HasExited: false })
                {
                    _process.Kill(entireProcessTree: true);
                    _process.WaitForExit(2000);
                }
            }
            catch { }
            try { _process?.Dispose(); } catch { }
            _process = null;
        }
    }

    public ValueTask DisposeAsync()
    {
        StopProcess();
        return ValueTask.CompletedTask;
    }

    private readonly record struct WorkerReply(bool Ok, string Error);
}
