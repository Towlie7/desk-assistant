// Is the user busy? Asked right before she would speak on her own, with one short hidden PowerShell call, so
// nothing runs in between. It answers with one line of three numbers and nothing else: no window titles and no
// program names leave the script.
//   state  Windows' own notification state: 2 = fullscreen app, 3 = fullscreen game, 4 = presentation,
//          1 = locked or away, 5 = free
//   full   1 = the window in front covers its whole monitor (borderless games Windows does not report)
//   mic    1 = another running program is using the microphone, most likely a call

const SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$own = '@OWN@'
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class Busy {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int l, t, r, b; }
  [StructLayout(LayoutKind.Sequential)] public struct M { public int size; public R all, work; public uint flags; }
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int s);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out R r);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr w);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr w, uint f);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr m, ref M i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder s, int n);
  public static int State() { int s; return SHQueryUserNotificationState(out s) == 0 ? s : 0; }
  public static int Full() {
    SetProcessDPIAware();
    IntPtr w = GetForegroundWindow();
    if (w == IntPtr.Zero || IsZoomed(w)) return 0;
    StringBuilder c = new StringBuilder(64); GetClassName(w, c, 64);
    string n = c.ToString();
    if (n == "Progman" || n == "WorkerW") return 0;
    R r; M i = new M(); i.size = Marshal.SizeOf(typeof(M));
    if (!GetWindowRect(w, out r) || !GetMonitorInfo(MonitorFromWindow(w, 2), ref i)) return 0;
    return r.l <= i.all.l && r.t <= i.all.t && r.r >= i.all.r && r.b >= i.all.b ? 1 : 0;
  }
}
'@
$mic = 0
$key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone'
$using = @(foreach ($place in @($key, "$key\\NonPackaged")) {
  Get-ChildItem -LiteralPath $place -ErrorAction SilentlyContinue | Where-Object {
    $_.GetValue('LastUsedTimeStart') -and $_.GetValue('LastUsedTimeStop') -eq 0
  } | ForEach-Object { $_.PSChildName }
})
if ($using.Count) {
  # A program that crashed while listening stays marked, so it only counts while it is running.
  $running = @(Get-Process | ForEach-Object { try { $_.Path } catch { } } | Where-Object { $_ } | Select-Object -Unique)
  foreach ($name in $using) {
    $path = $name.Replace('#', '\\')
    if ($path -eq $own) { continue }
    if ($name.Contains('#')) { $hit = $running -contains $path }
    else {
      $cut = $name.LastIndexOf('_')
      $part = '\\WindowsApps\\' + $(if ($cut -gt 0) { $name.Substring(0, $cut) } else { $name }) + '_'
      $hit = @($running | Where-Object { $_.IndexOf($part, [StringComparison]::OrdinalIgnoreCase) -ge 0 }).Count -gt 0
    }
    if ($hit) { $mic = 1; break }
  }
}
'state={0} full={1} mic={2}' -f [Busy]::State(), [Busy]::Full(), $mic
`;

const UNKNOWN = { known: false, busy: true };

function parseBusy(out) {
  const m = /state=([1-7]) full=([01]) mic=([01])/.exec(String(out || ''));
  if (!m) return UNKNOWN;
  return { known: true, busy: Number(m[1]) <= 4 || m[2] === '1' || m[3] === '1' };
}

function createBusyCheck({ execFile, exePath }) {
  const script = SCRIPT.replace('@OWN@', () => String(exePath).replace(/'/g, "''"));
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return () => new Promise((resolve) => {
    try {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
        { timeout: 8000, windowsHide: true }, (err, out) => resolve(err ? UNKNOWN : parseBusy(out)));
    } catch { resolve(UNKNOWN); }
  });
}

module.exports = { parseBusy, createBusyCheck };
