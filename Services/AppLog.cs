using System.Text;

namespace ListenCraft.Services;

/// <summary>
/// 极简日志：打包成 GUI 版（无控制台）时写文件，源码运行时同时打到控制台。
/// 任何异常都吞掉——日志问题不能影响主流程。
/// </summary>
public static class AppLog
{
    private static readonly object Gate = new();
    private static string? _file;
    private static bool _console;

    public static string? CurrentFile => _file;

    public static void Init(string? file, bool console)
    {
        _file = file;
        _console = console;
        if (file is null) return;
        try
        {
            var dir = Path.GetDirectoryName(file);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            // 日志超过 2 MB 就重开一个，避免无限增长
            if (File.Exists(file) && new FileInfo(file).Length > 2 * 1024 * 1024) File.Delete(file);
        }
        catch { }
        Write("========================================", stamp: false);
        Write("听匠 启动", stamp: false);
    }

    public static void Write(string line, bool stamp = true)
    {
        if (_console)
        {
            try { Console.WriteLine(line); } catch { }
        }
        if (_file is null) return;
        lock (Gate)
        {
            try
            {
                File.AppendAllText(_file,
                    (stamp ? DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss  ") : "") + line + Environment.NewLine,
                    Encoding.UTF8);
            }
            catch { }
        }
    }
}
