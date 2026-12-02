// Agente del escritorio seguro. Lo lanza el núcleo (SYSTEM) en la misma sesión y habla con él por stdin/stdout.
//
// Windows muestra los avisos de UAC, la pantalla de bloqueo y la de inicio de sesión en otro escritorio
// ("Winlogon"), que la captura de Chromium no ve y donde el ratón y el teclado del núcleo no llegan. Este agente
// sigue el escritorio activo: avisa cuando cambia y, mientras no sea el normal, lo captura y aplica en él el ratón
// y el teclado. Su hilo principal no tiene ventanas, así que puede pasarse a cualquier escritorio.
//
// Tramas en los dos sentidos: [longitud u32 LE][tipo u8][datos]
//   núcleo -> agente: 0 JSON {"cap":true|false,"w":ancho,"h":alto,"fps":n} · 1 estructuras INPUT para SendInput
//   agente -> núcleo: 0 JSON {"desk":"Default"|"Winlogon"|...,"x","y","w","h"} · 1 imagen [ancho u16][alto u16][BGRA]
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

class Agente {
  static readonly object outLock = new object();
  static Stream stdout;
  static volatile bool capture;
  static volatile int maxW = 1280, maxH = 800, fps = 8;
  static string current = "";

  static int Main() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { } // píxeles reales en todos los monitores
    stdout = Console.OpenStandardOutput();
    var reader = new Thread(ReadLoop) { IsBackground = true };
    reader.Start();
    long next = 0;
    while (true) {
      long now = Environment.TickCount;
      string name = AttachInput();
      if (name != current) {
        current = name;
        int x = GetSystemMetrics(76), y = GetSystemMetrics(77), w = GetSystemMetrics(78), h = GetSystemMetrics(79);
        Send(0, System.Text.Encoding.UTF8.GetBytes("{\"desk\":\"" + name + "\",\"x\":" + x + ",\"y\":" + y + ",\"w\":" + w + ",\"h\":" + h + "}"));
      }
      if (capture && name != "Default" && name != "" && now >= next) {
        next = now + 1000 / Math.Max(1, fps);
        try { Grab(); } catch { }
      }
      Thread.Sleep(capture && name != "Default" ? 20 : 250);
    }
  }

  /** Pasa este hilo al escritorio que recibe la entrada y devuelve su nombre ("" si no se puede). */
  [ThreadStatic] static IntPtr mine;
  static string AttachInput() {
    IntPtr d = OpenInputDesktop(0, false, 0x10000000 /* GENERIC_ALL */);
    if (d == IntPtr.Zero) return "";
    string name = DeskName(d);
    if (!SetThreadDesktop(d)) { CloseDesktop(d); return name; }
    if (mine != IntPtr.Zero) CloseDesktop(mine); // el anterior ya no lo usa este hilo
    mine = d;
    return name;
  }
  static string DeskName(IntPtr d) {
    var buf = new byte[256]; uint need;
    if (!GetUserObjectInformationW(d, 2 /* UOI_NAME */, buf, (uint)buf.Length, out need)) return "";
    return System.Text.Encoding.Unicode.GetString(buf, 0, (int)Math.Max(0, need - 2)).TrimEnd('\0');
  }

  /** Captura todo el escritorio virtual con GDI, reducido a como mucho maxW x maxH. */
  static void Grab() {
    int x = GetSystemMetrics(76), y = GetSystemMetrics(77), w = GetSystemMetrics(78), h = GetSystemMetrics(79);
    if (w <= 0 || h <= 0) return;
    double k = Math.Min(1.0, Math.Min((double)maxW / w, (double)maxH / h));
    int ow = Math.Max(2, ((int)(w * k)) & ~1), oh = Math.Max(2, ((int)(h * k)) & ~1);
    IntPtr screen = GetDC(IntPtr.Zero);
    IntPtr mem = CreateCompatibleDC(screen);
    IntPtr bmp = CreateCompatibleBitmap(screen, ow, oh);
    IntPtr old = SelectObject(mem, bmp);
    try {
      SetStretchBltMode(mem, 4 /* HALFTONE */);
      StretchBlt(mem, 0, 0, ow, oh, screen, x, y, w, h, 0x00CC0020 | 0x40000000 /* SRCCOPY | CAPTUREBLT */);
      var bi = new BITMAPINFOHEADER { biSize = 40, biWidth = ow, biHeight = -oh, biPlanes = 1, biBitCount = 32 };
      var px = new byte[ow * oh * 4];
      GetDIBits(mem, bmp, 0, (uint)oh, px, ref bi, 0);
      var body = new byte[4 + px.Length];
      body[0] = (byte)(ow & 0xff); body[1] = (byte)(ow >> 8); body[2] = (byte)(oh & 0xff); body[3] = (byte)(oh >> 8);
      Buffer.BlockCopy(px, 0, body, 4, px.Length);
      Send(1, body);
    } finally {
      SelectObject(mem, old); DeleteObject(bmp); DeleteDC(mem); ReleaseDC(IntPtr.Zero, screen);
    }
  }

  static void ReadLoop() {
    var input = Console.OpenStandardInput();
    var head = new byte[5];
    while (true) {
      if (!ReadFull(input, head, 5)) Environment.Exit(0); // el núcleo se fue
      int len = BitConverter.ToInt32(head, 0);
      if (len < 0 || len > 1 << 20) Environment.Exit(1);
      var body = new byte[len];
      if (!ReadFull(input, body, len)) Environment.Exit(0);
      if (head[4] == 0) Control(System.Text.Encoding.UTF8.GetString(body));
      else if (head[4] == 1 && len % 40 == 0 && len > 0) Inject(body);
    }
  }
  static void Control(string json) {
    capture = json.Contains("\"cap\":true");
    maxW = Num(json, "w", maxW); maxH = Num(json, "h", maxH); fps = Num(json, "fps", fps);
  }
  static int Num(string json, string key, int def) {
    int i = json.IndexOf("\"" + key + "\":");
    if (i < 0) return def;
    i += key.Length + 3;
    int j = i; while (j < json.Length && char.IsDigit(json[j])) j++;
    int v; return int.TryParse(json.Substring(i, j - i), out v) && v > 0 ? v : def;
  }
  /** SendInput desde un hilo pasado al escritorio activo, para que llegue también al seguro. */
  static void Inject(byte[] inputs) {
    AttachInput();
    var h = GCHandle.Alloc(inputs, GCHandleType.Pinned);
    try { SendInput((uint)(inputs.Length / 40), h.AddrOfPinnedObject(), 40); } finally { h.Free(); }
  }
  static bool ReadFull(Stream s, byte[] b, int n) {
    int off = 0;
    while (off < n) { int r = s.Read(b, off, n - off); if (r <= 0) return false; off += r; }
    return true;
  }
  static void Send(byte type, byte[] body) {
    lock (outLock) {
      var head = new byte[5];
      BitConverter.GetBytes(body.Length).CopyTo(head, 0);
      head[4] = type;
      try { stdout.Write(head, 0, 5); stdout.Write(body, 0, body.Length); stdout.Flush(); } catch { Environment.Exit(0); }
    }
  }

  [StructLayout(LayoutKind.Sequential)]
  struct BITMAPINFOHEADER { public int biSize, biWidth, biHeight; public short biPlanes, biBitCount; public int biCompression, biSizeImage, biXPelsPerMeter, biYPelsPerMeter, biClrUsed, biClrImportant; }
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetThreadDesktop(IntPtr d);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr d);
  [DllImport("user32.dll")] static extern bool GetUserObjectInformationW(IntPtr h, int index, byte[] info, uint len, out uint need);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
  [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);
  [DllImport("user32.dll")] static extern uint SendInput(uint n, IntPtr inputs, int size);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleBitmap(IntPtr dc, int w, int h);
  [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
  [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
  [DllImport("gdi32.dll")] static extern int SetStretchBltMode(IntPtr dc, int mode);
  [DllImport("gdi32.dll")] static extern bool StretchBlt(IntPtr dst, int x, int y, int w, int h, IntPtr src, int sx, int sy, int sw, int sh, uint rop);
  [DllImport("gdi32.dll")] static extern int GetDIBits(IntPtr dc, IntPtr bmp, uint start, uint lines, byte[] bits, ref BITMAPINFOHEADER bi, uint usage);
}
