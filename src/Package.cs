using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Reflection;
using System.Text.RegularExpressions;

namespace Sala
{
    // Load installed files or the allowlisted runtime inside the personal EXE.
    sealed class Package
    {
        internal static readonly string[] Runtime = (
            "ad-icon.cjs bridge.cjs capture.cjs choices.cjs engine.cjs host.cjs keys.mjs "+
            "local-skip.cjs menu.cjs panel.cjs patterns.json playback-sleep.cjs power.cjs radio.json "+
            "read-menu.ps1 reader.cjs remote.cjs skip.cjs smart.cjs stream.cjs volume.cjs"
        ).Split(' ');
        const int MaxBytes = 8 * 1024 * 1024;
        internal readonly Dictionary<string, byte[]> Files =
            new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase);
        internal readonly string Version, Origin;
        int size;

        internal static Package Read(string path) { return new Package(Path.GetFullPath(path)); }

        internal static Package Embedded(Assembly assembly) {
            using(var input=assembly.GetManifestResourceStream("SalaTV.zip")) {
                if(input==null) throw new InvalidDataException("Falta el puente integrado.");
                return new Package(null,input);
            }
        }

        Package(string path,Stream embedded=null)
        {
            if (embedded!=null) ReadZip(embedded);
            else if (path.EndsWith(".zip", StringComparison.OrdinalIgnoreCase)) {
                using (var file=File.OpenRead(path)) ReadZip(file);
            }
            else {
                var dir = Directory.Exists(path) ? path : Path.GetDirectoryName(path);
                foreach (string name in Runtime) {
                    var file = Path.Combine(dir, name);
                    if (!File.Exists(file)) continue;
                    if ((File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0)
                        throw new InvalidDataException("Se requiere una copia local de " + name);
                    using (var stream = File.OpenRead(file)) Add(name, stream);
                }
            }
            foreach (string name in Runtime)
                if (!Files.ContainsKey(name)) throw new InvalidDataException("Falta " + name + " en el paquete de Sala TV.");
            var main = Encoding.UTF8.GetString(Files["bridge.cjs"]);
            Origin = Regex.Match(main, @"\b(?:origin|site|allowedOrigin)\s*[:=]\s*['""\x60](https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+chatgpt\.site)/?['""\x60]", RegexOptions.IgnoreCase).Groups[1].Value;
            Version = Regex.Match(main, @"\brelease['""]?\s*[:=]\s*['""](2\.10(?:\.1)?)['""]", RegexOptions.IgnoreCase).Groups[1].Value;
            if (Version == "" || Origin == "" || !main.Contains("38941"))
                throw new InvalidDataException("Se requiere el puente Sala TV 2.10.1 con su sitio privado y puerto local originales.");
            foreach (var pair in Files.Where(f=>f.Key.EndsWith(".cjs") || f.Key.EndsWith(".mjs"))) {
                var script = Encoding.UTF8.GetString(pair.Value);
                foreach (Match m in Regex.Matches(script, @"\brequire\s*\(\s*['""]\./([^'""]+)['""]")) {
                    var dep = m.Groups[1].Value;
                    if (!Files.ContainsKey(dep) && !Files.ContainsKey(dep+".json"))
                        throw new InvalidDataException("El paquete requiere un archivo adicional: " + dep);
                }
            }
        }

        void ReadZip(Stream input)
        {
            if (input.Length > 16 * 1024 * 1024)
                throw new InvalidDataException("ZIP demasiado grande.");
            using (var zip = new ZipArchive(input,ZipArchiveMode.Read)) {
                if (zip.Entries.Count > 256) throw new InvalidDataException("Demasiados archivos.");
                string root = null;
                var entries = new Dictionary<string,ZipArchiveEntry>(StringComparer.OrdinalIgnoreCase);
                foreach (var entry in zip.Entries) {
                    string name = entry.FullName.Replace('\\','/');
                    if (name.StartsWith("/") || name.Contains(":") || name.Split('/').Contains("..") || entries.ContainsKey(name))
                        throw new InvalidDataException("Ruta insegura o repetida en el ZIP.");
                    entries.Add(name, entry);
                    int start = name.LastIndexOf('/')+1;
                    if (name.Substring(start).Equals("bridge.cjs",StringComparison.OrdinalIgnoreCase)) {
                        if (root != null) throw new InvalidDataException("Hay varios puentes en el ZIP.");
                        root = name.Substring(0,start);
                    }
                }
                if (root == null) throw new InvalidDataException("No se encontró bridge.cjs.");
                // The output filenames come exclusively from the fixed allowlist.
                foreach (var name in Runtime) {
                    ZipArchiveEntry file;
                    if (!entries.TryGetValue(root+name, out file)) continue;
                    using (var stream = file.Open()) Add(name, stream);
                }
            }
        }

        void Add(string name, Stream stream)
        {
            var buffer = new byte[8192];
            using (var dst = new MemoryStream()) {
                int n;
                while ((n = stream.Read(buffer,0,buffer.Length)) != 0) {
                    if ((size += n) > MaxBytes) throw new InvalidDataException("El paquete excede 8 MB.");
                    dst.Write(buffer,0,n);
                }
                if (dst.Length == 0) throw new InvalidDataException("Archivo vacío: " + name);
                Files.Add(name, dst.ToArray());
            }
        }
    }
}
