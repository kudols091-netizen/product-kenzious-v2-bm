using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

namespace KenziousV2Tray
{
    internal static class Program
    {
        private const string MutexName = "Global\\KenziousV2WorkerTrayMutex";
        private const string WebAppUrl = "https://v2.kenzious.com/";
        private const string RunRegPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string RunValueName = "KenziousV2Worker";

        private static Mutex _mutex;
        private static NotifyIcon _trayIcon;
        private static Process _nodeProc;
        private static volatile bool _isExiting;
        private static string _installDir;
        private static string _dataDir;
        private static ToolStripMenuItem _statusItem;
        private static ToolStripMenuItem _autoStartItem;

        [STAThread]
        private static void Main(string[] args)
        {
            bool createdNew;
            _mutex = new Mutex(true, MutexName, out createdNew);
            if (!createdNew)
            {
                // Already running — open WebApp directly so double-click feels responsive
                OpenUrl(WebAppUrl);
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            _installDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            _dataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "KenziousV2"
            );
            Directory.CreateDirectory(_dataDir);

            // Clean up any stale worker (e.g. older .bat) holding port 8789 before starting fresh
            ClearStalePort8789();
            InitTrayIcon();
            StartNodeWorker();

            bool silent = args != null && Array.Exists(args, a => a.Equals("--silent", StringComparison.OrdinalIgnoreCase));
            if (!silent)
            {
                _trayIcon.ShowBalloonTip(
                    4500,
                    "Kenzious V2 Worker dang chay ngam",
                    "San sang tren 127.0.0.1:8789 (Chromium 159). Nhan vao day de mo v2.kenzious.com!",
                    ToolTipIcon.Info
                );
            }

            Application.ApplicationExit += (s, e) => ShutdownWorkerSync();
            Application.Run();

            try { _mutex.ReleaseMutex(); } catch { }
            _mutex.Dispose();
        }

        private static void InitTrayIcon()
        {
            var menu = new ContextMenuStrip();

            _statusItem = new ToolStripMenuItem("Kenzious V2 Worker v2.8.2 (127.0.0.1:8789 - Chromium 159)")
            {
                Enabled = false,
                Font = new Font(menu.Font, FontStyle.Bold)
            };
            menu.Items.Add(_statusItem);
            menu.Items.Add(new ToolStripSeparator());

            var openWebItem = new ToolStripMenuItem("Mo Kenzious V2 (https://v2.kenzious.com)", null, (s, e) => OpenUrl(WebAppUrl));
            menu.Items.Add(openWebItem);

            var stopPoolItem = new ToolStripMenuItem("Tat toan bo Pool Chrome IG", null, (s, e) =>
            {
                Task.Run(() =>
                {
                    PostLocal("/browser/stop-pool", "{\"baseIgPort\":9224,\"count\":5}");
                    _trayIcon.ShowBalloonTip(2500, "Kenzious V2", "Da tat toan bo Pool Chrome IG & Proxy.", ToolTipIcon.Info);
                });
            });
            menu.Items.Add(stopPoolItem);

            var hotUpdateItem = new ToolStripMenuItem("Cap nhat nhanh Worker (2 giay)", null, (s, e) =>
            {
                Task.Run(() =>
                {
                    bool ok = PostLocal("/self-update", "{}");
                    if (!ok)
                    {
                        _trayIcon.ShowBalloonTip(3000, "Kenzious V2", "Khong the cap nhat luc nay (co the dang co Job chay hoac mat mang).", ToolTipIcon.Warning);
                    }
                });
            });
            menu.Items.Add(hotUpdateItem);

            var restartItem = new ToolStripMenuItem("Khoi dong lai Worker", null, (s, e) =>
            {
                Task.Run(() =>
                {
                    StopNodeProcess();
                    Thread.Sleep(500);
                    StartNodeWorker();
                    _trayIcon.ShowBalloonTip(2500, "Kenzious V2", "Da khoi dong lai Worker thanh cong.", ToolTipIcon.Info);
                });
            });
            menu.Items.Add(restartItem);

            var openDataItem = new ToolStripMenuItem("Mo thu muc du lieu (%LOCALAPPDATA%\\KenziousV2)", null, (s, e) =>
            {
                try { Process.Start("explorer.exe", _dataDir); } catch { }
            });
            menu.Items.Add(openDataItem);

            menu.Items.Add(new ToolStripSeparator());

            _autoStartItem = new ToolStripMenuItem("Tu khoi dong cung Windows")
            {
                CheckOnClick = true,
                Checked = IsAutoStartEnabled()
            };
            _autoStartItem.Click += (s, e) => SetAutoStart(_autoStartItem.Checked);
            menu.Items.Add(_autoStartItem);

            menu.Items.Add(new ToolStripSeparator());

            var exitItem = new ToolStripMenuItem("Thoat Kenzious Worker", null, (s, e) =>
            {
                _isExiting = true;
                ShutdownWorkerSync();
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
                Application.Exit();
            });
            menu.Items.Add(exitItem);

            _trayIcon = new NotifyIcon
            {
                Icon = LoadOrCreateTrayIcon(),
                Text = "Kenzious V2 Worker (127.0.0.1:8789)",
                ContextMenuStrip = menu,
                Visible = true
            };
            _trayIcon.DoubleClick += (s, e) => OpenUrl(WebAppUrl);
            _trayIcon.BalloonTipClicked += (s, e) => OpenUrl(WebAppUrl);
        }

        private static Icon LoadOrCreateTrayIcon()
        {
            string icoPath = Path.Combine(_installDir, "app.ico");
            if (File.Exists(icoPath))
            {
                try { return new Icon(icoPath); } catch { }
            }

            // Fallback: crisp vector-drawn blue/cyan "K" badge icon
            using (var bmp = new Bitmap(32, 32))
            using (var g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                using (var brush = new LinearGradientBrush(new Rectangle(0, 0, 32, 32), Color.FromArgb(37, 99, 235), Color.FromArgb(6, 182, 212), 45f))
                {
                    g.FillEllipse(brush, 1, 1, 30, 30);
                }
                using (var font = new Font("Segoe UI", 16f, FontStyle.Bold, GraphicsUnit.Pixel))
                using (var sf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
                {
                    g.DrawString("K", font, Brushes.White, new RectangleF(0, 1, 32, 31), sf);
                }
                return Icon.FromHandle(bmp.GetHicon());
            }
        }

        private static void StartNodeWorker()
        {
            if (_isExiting) return;

            string nodeExe = Path.Combine(_installDir, "runtime", "node.exe");
            if (!File.Exists(nodeExe)) nodeExe = "node.exe";

            string serverJs = Path.Combine(_installDir, "runner", "server.mjs");
            if (!File.Exists(serverJs))
            {
                MessageBox.Show(
                    "Khong tim thay runner\\server.mjs trong thu muc cai dat:\n" + _installDir,
                    "Kenzious V2 Worker",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return;
            }

            string bundledChrome = Path.Combine(_installDir, "chromium", "chrome.exe");
            string extDir = Path.Combine(_installDir, "extension");

            var psi = new ProcessStartInfo
            {
                FileName = nodeExe,
                Arguments = "\"" + serverJs + "\"",
                WorkingDirectory = Path.Combine(_installDir, "runner"),
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };

            psi.EnvironmentVariables["KZ_DATA_DIR"] = _dataDir;
            psi.EnvironmentVariables["KZ_RUNNER_PORT"] = "8789";
            if (File.Exists(bundledChrome)) psi.EnvironmentVariables["KZ_CHROME_PATH"] = bundledChrome;
            if (Directory.Exists(extDir)) psi.EnvironmentVariables["KZ_EXTENSION_DIR"] = extDir;

            try
            {
                string logFile = Path.Combine(_dataDir, "worker.log");
                var proc = new Process { StartInfo = psi, EnableRaisingEvents = true };
                proc.OutputDataReceived += (s, e) =>
                {
                    if (!string.IsNullOrEmpty(e.Data)) AppendLog(logFile, e.Data);
                };
                proc.ErrorDataReceived += (s, e) =>
                {
                    if (!string.IsNullOrEmpty(e.Data)) AppendLog(logFile, "[ERR] " + e.Data);
                };
                proc.Exited += (s, e) =>
                {
                    if (_isExiting) return;
                    int code = 0;
                    try { code = proc.ExitCode; } catch { }
                    if (code == 42)
                    {
                        Thread.Sleep(600);
                        if (!_isExiting)
                        {
                            StartNodeWorker();
                            try
                            {
                                _trayIcon.ShowBalloonTip(3000, "Kenzious V2 Worker", "Da cap nhat nhanh phien ban moi thanh cong!", ToolTipIcon.Info);
                            }
                            catch { }
                        }
                        return;
                    }
                    Thread.Sleep(2500);
                    if (!_isExiting) StartNodeWorker();
                };

                proc.Start();
                proc.BeginOutputReadLine();
                proc.BeginErrorReadLine();
                _nodeProc = proc;
            }
            catch (Exception ex)
            {
                AppendLog(Path.Combine(_dataDir, "worker.log"), "[FATAL] " + ex.Message);
            }
        }

        private static readonly object LogLock = new object();
        private static void AppendLog(string logFile, string line)
        {
            try
            {
                lock (LogLock)
                {
                    if (File.Exists(logFile) && new FileInfo(logFile).Length > 2 * 1024 * 1024)
                    {
                        File.WriteAllText(logFile, "");
                    }
                    File.AppendAllText(logFile, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + line + Environment.NewLine);
                }
            }
            catch { }
        }

        private static void ClearStalePort8789()
        {
            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = "cmd.exe",
                    Arguments = "/c for /f \"tokens=5\" %a in ('netstat -aon ^| findstr :8789 ^| findstr LISTENING') do taskkill /F /PID %a",
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };
                using (var p = Process.Start(psi))
                {
                    if (p != null) p.WaitForExit(3000);
                }
                Thread.Sleep(400);
            }
            catch { }
        }

        private static void StopNodeProcess()
        {
            var p = _nodeProc;
            _nodeProc = null;
            if (p != null)
            {
                try
                {
                    if (!p.HasExited) p.Kill();
                }
                catch { }
                try { p.Dispose(); } catch { }
            }
        }

        private static void ShutdownWorkerSync()
        {
            _isExiting = true;
            try { PostLocal("/browser/stop-pool", "{\"baseIgPort\":9224,\"count\":5}"); } catch { }
            StopNodeProcess();
        }

        private static bool PostLocal(string path, string jsonBody)
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:8789" + path);
                req.Method = "POST";
                req.ContentType = "application/json";
                req.Timeout = 15000;
                byte[] data = System.Text.Encoding.UTF8.GetBytes(jsonBody);
                using (var s = req.GetRequestStream()) s.Write(data, 0, data.Length);
                using (var resp = req.GetResponse()) { return true; }
            }
            catch { return false; }
        }

        private static void OpenUrl(string url)
        {
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
        }

        private static bool IsAutoStartEnabled()
        {
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(RunRegPath, false))
                {
                    return key != null && key.GetValue(RunValueName) != null;
                }
            }
            catch { return false; }
        }

        private static void SetAutoStart(bool enabled)
        {
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(RunRegPath, true))
                {
                    if (key == null) return;
                    if (enabled)
                    {
                        key.SetValue(RunValueName, "\"" + Application.ExecutablePath + "\" --silent");
                    }
                    else
                    {
                        key.DeleteValue(RunValueName, false);
                    }
                }
            }
            catch { }
        }
    }
}
