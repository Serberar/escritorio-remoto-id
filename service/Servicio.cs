// Servicio de Windows de Escritorio Remoto ID. Se compila con el csc de .NET Framework 4.8, que viene con Windows
// (scripts/build-service.js), así que los equipos no necesitan instalar nada más.
//
// Corre como SYSTEM en la sesión 0 y se ocupa de dos cosas:
//  - Mantener el núcleo ("<programa>.exe --core") como SYSTEM en la sesión que se ve en pantalla. Si se cierra, o
//    cambia la sesión (inicio de sesión, cambio de usuario), lo vuelve a lanzar.
//  - Abrir la interfaz ("<programa>.exe --hidden") como el usuario cuando hay alguien con la sesión iniciada. Si el
//    usuario la cierra con Salir, se respeta hasta su próximo inicio de sesión.
//  - Ctrl + Alt + Supr: Windows solo deja generarlo a un servicio (SendSAS). El núcleo lo pide por la tubería
//    \\.\pipe\EscritorioRemotoID-sas, que solo puede abrir SYSTEM.
//
// Uso: EscritorioRemotoIDServicio.exe "<ruta del programa>.exe"   (así lo registra el instalador)
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Runtime.InteropServices;
using System.ServiceProcess;
using System.Threading;

class Servicio : ServiceBase {
  const string NAME = "EscritorioRemotoID";
  static string app;
  static readonly string dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), NAME);
  Thread loop;
  volatile bool stopping;

  static int Main(string[] args) {
    if (args.Length < 1 || !File.Exists(args[0])) { Console.Error.WriteLine("Uso: EscritorioRemotoIDServicio.exe \"<programa>.exe\""); return 1; }
    app = Path.GetFullPath(args[0]);
    ServiceBase.Run(new Servicio());
    return 0;
  }
  public Servicio() { ServiceName = NAME; CanStop = true; CanShutdown = true; }
  protected override void OnStart(string[] args) {
    Log("arranca, programa " + app);
    // Arranque en modo seguro pedido desde una sesión: se quita la marca para que el próximo reinicio sea normal.
    if (GetSystemMetrics(67 /* SM_CLEANBOOT */) != 0) {
      try {
        var p = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "bcdedit.exe"), "/deletevalue {current} safeboot") { UseShellExecute = false, CreateNoWindow = true });
        p.WaitForExit(10000);
        Log("modo seguro: el próximo arranque será normal");
      } catch (Exception e) { Log("bcdedit: " + e.Message); }
    }
    loop = new Thread(Loop) { IsBackground = true, Name = "vigilante" };
    loop.Start();
    new Thread(SasLoop) { IsBackground = true, Name = "sas" }.Start();
  }
  protected override void OnStop() { Stop(false); }
  protected override void OnShutdown() { Stop(false); }
  void Stop(bool quiet) {
    stopping = true;
    if (loop != null) loop.Join(5000);
    Kill(ref core);
    Kill(ref ui);
    if (!quiet) Log("parado");
  }

  // ---------------------------------------------------------------- vigilancia
  Child core, ui;
  string uiQuitUser;       // usuario que cerró la interfaz con Salir: no se le vuelve a abrir hasta que cambie
  DateTime[] coreStarts = new DateTime[0];

  void Loop() {
    while (!stopping) {
      try { Tick(); } catch (Exception e) { Log("error: " + e.Message); }
      for (int i = 0; i < 20 && !stopping; i++) Thread.Sleep(100);
    }
  }
  void Tick() {
    uint sid = WTSGetActiveConsoleSessionId();
    if (sid == 0xFFFFFFFF) return; // cambiando de sesión
    // Núcleo: como SYSTEM en la sesión de la consola.
    if (core != null && (core.Exited() || core.Session != sid)) {
      if (!core.Exited()) Log("cambia la sesión " + core.Session + " -> " + sid + ": se relanza el núcleo");
      else Log("el núcleo terminó (código " + core.ExitCode() + ")");
      Kill(ref core);
    }
    if (core == null && Backoff()) {
      core = Child.AsSystem(app, "\"" + app + "\" --core", sid);
      if (core != null) Log("núcleo lanzado, pid " + core.Pid + ", sesión " + sid);
    }
    // Interfaz: como el usuario con la sesión iniciada en la consola.
    string user = SessionUser(sid);
    if (ui != null && (ui.Session != sid || ui.Exited())) {
      if (ui.Exited() && ui.ExitCode() == 0 && ui.Session == sid) uiQuitUser = user; // Salir desde la bandeja
      Kill(ref ui);
    }
    if (user == null) { uiQuitUser = null; return; } // pantalla de inicio: nadie a quien mostrar nada
    if (uiQuitUser != null && uiQuitUser != user) uiQuitUser = null;
    if (ui == null && uiQuitUser == null) {
      ui = Child.AsUser(app, "\"" + app + "\" --hidden", sid);
      if (ui != null) Log("interfaz lanzada para " + user + ", pid " + ui.Pid);
    }
  }
  /** Como mucho 5 arranques del núcleo por minuto; si no, espera. */
  bool Backoff() {
    DateTime now = DateTime.UtcNow;
    var recent = Array.FindAll(coreStarts, t => (now - t).TotalSeconds < 60);
    if (recent.Length >= 5) return false;
    Array.Resize(ref recent, recent.Length + 1);
    recent[recent.Length - 1] = now;
    coreStarts = recent;
    return true;
  }
  static void Kill(ref Child c) { if (c != null) { c.Kill(); c = null; } }

  static string SessionUser(uint sid) {
    IntPtr buf; uint bytes;
    if (!WTSQuerySessionInformationW(IntPtr.Zero, sid, 5, out buf, out bytes)) return null;
    try { string u = Marshal.PtrToStringUni(buf); return string.IsNullOrEmpty(u) ? null : u; } finally { WTSFreeMemory(buf); }
  }

  // ---------------------------------------------------------------- Ctrl + Alt + Supr
  void SasLoop() {
    AllowServiceSas();
    while (!stopping) {
      try {
        var sec = new PipeSecurity();
        sec.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), PipeAccessRights.FullControl, AccessControlType.Allow));
        using (var pipe = new NamedPipeServerStream(NAME + "-sas", PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.None, 64, 64, sec)) {
          pipe.WaitForConnection();
          var b = new byte[3];
          int n = pipe.Read(b, 0, 3);
          if (n == 3 && b[0] == 's' && b[1] == 'a' && b[2] == 's') { SendSAS(false); Log("Ctrl+Alt+Supr enviado"); }
        }
      } catch (Exception e) { Log("sas: " + e.Message); Thread.Sleep(1000); }
    }
  }
  /** La directiva SoftwareSASGeneration tiene que permitir a los servicios generar Ctrl + Alt + Supr (1 o 3). */
  static void AllowServiceSas() {
    try {
      using (var k = Microsoft.Win32.Registry.LocalMachine.CreateSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System")) {
        object v = k.GetValue("SoftwareSASGeneration");
        int cur = v is int ? (int)v : 0;
        if ((cur & 1) == 0) { k.SetValue("SoftwareSASGeneration", cur | 1, Microsoft.Win32.RegistryValueKind.DWord); Log("SoftwareSASGeneration " + cur + " -> " + (cur | 1)); }
      }
    } catch (Exception e) { Log("SoftwareSASGeneration: " + e.Message); }
  }
  [DllImport("sas.dll")] static extern void SendSAS(bool asUser);

  static readonly object logLock = new object();
  static void Log(string s) {
    lock (logLock) {
      try {
        Directory.CreateDirectory(dataDir);
        string f = Path.Combine(dataDir, "servicio.log");
        if (File.Exists(f) && new FileInfo(f).Length > 1024 * 1024) File.Delete(f);
        File.AppendAllText(f, DateTime.UtcNow.ToString("o") + " " + s + Environment.NewLine);
      } catch { }
    }
  }

  // ---------------------------------------------------------------- procesos en otra sesión
  class Child {
    public IntPtr Handle; public int Pid; public uint Session;
    public bool Exited() { return WaitForSingleObject(Handle, 0) == 0; }
    public int ExitCode() { uint c; return GetExitCodeProcess(Handle, out c) ? (int)c : -1; }
    public void Kill() { if (!Exited()) TerminateProcess(Handle, 1); CloseHandle(Handle); }

    /** Como SYSTEM (este mismo token) pero en la sesión indicada. */
    public static Child AsSystem(string exe, string cmd, uint sid) {
      IntPtr tok, dup;
      if (!OpenProcessToken(GetCurrentProcess(), TOKEN_ALL, out tok)) { Log("OpenProcessToken " + Marshal.GetLastWin32Error()); return null; }
      try {
        if (!DuplicateTokenEx(tok, TOKEN_ALL, IntPtr.Zero, 2, 1, out dup)) { Log("DuplicateTokenEx " + Marshal.GetLastWin32Error()); return null; }
        try {
          if (!SetTokenInformation(dup, 12, ref sid, 4)) { Log("SetTokenInformation " + Marshal.GetLastWin32Error()); return null; }
          return Start(dup, exe, cmd, sid);
        } finally { CloseHandle(dup); }
      } finally { CloseHandle(tok); }
    }
    /** Como el usuario con la sesión iniciada en esa sesión. */
    public static Child AsUser(string exe, string cmd, uint sid) {
      IntPtr tok;
      if (!WTSQueryUserToken(sid, out tok)) return null; // nadie con la sesión iniciada
      try { return Start(tok, exe, cmd, sid); } finally { CloseHandle(tok); }
    }
    static Child Start(IntPtr token, string exe, string cmd, uint sid) {
      IntPtr env;
      if (!CreateEnvironmentBlock(out env, token, false)) env = IntPtr.Zero;
      try {
        var si = new STARTUPINFO(); si.cb = Marshal.SizeOf(si); si.lpDesktop = @"winsta0\default";
        PROCESS_INFORMATION pi;
        if (!CreateProcessAsUser(token, exe, cmd, IntPtr.Zero, IntPtr.Zero, false, 0x400 /* CREATE_UNICODE_ENVIRONMENT */, env, Path.GetDirectoryName(exe), ref si, out pi)) {
          Log("CreateProcessAsUser " + Marshal.GetLastWin32Error());
          return null;
        }
        CloseHandle(pi.hThread);
        return new Child { Handle = pi.hProcess, Pid = pi.dwProcessId, Session = sid };
      } finally { if (env != IntPtr.Zero) DestroyEnvironmentBlock(env); }
    }
  }

  // ---------------------------------------------------------------- Windows
  const uint TOKEN_ALL = 0xF01FF;
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct STARTUPINFO { public int cb; public string lpReserved, lpDesktop, lpTitle; public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags; public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
  [StructLayout(LayoutKind.Sequential)]
  struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("kernel32.dll")] static extern uint WTSGetActiveConsoleSessionId();
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint code);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr h, uint code);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr h, uint access, out IntPtr tok);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool DuplicateTokenEx(IntPtr tok, uint access, IntPtr attrs, int imp, int type, out IntPtr dup);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool SetTokenInformation(IntPtr tok, int cls, ref uint info, int len);
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcessAsUser(IntPtr tok, string app, string cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string dir, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
  [DllImport("userenv.dll", SetLastError = true)] static extern bool CreateEnvironmentBlock(out IntPtr env, IntPtr tok, bool inherit);
  [DllImport("userenv.dll")] static extern bool DestroyEnvironmentBlock(IntPtr env);
  [DllImport("wtsapi32.dll", SetLastError = true)] static extern bool WTSQueryUserToken(uint sid, out IntPtr tok);
  [DllImport("wtsapi32.dll")] static extern bool WTSQuerySessionInformationW(IntPtr server, uint sid, int cls, out IntPtr buf, out uint bytes);
  [DllImport("wtsapi32.dll")] static extern void WTSFreeMemory(IntPtr p);
}
