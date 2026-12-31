using System;
using System.IO;
using System.Linq;
using System.IO.Compression;
using System.Reflection;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;

namespace Sala
{
    sealed class Options
    {
        internal readonly bool Screen, Skip, Browser;
        internal Options(bool screen, bool skip, bool browser) {
            Screen=screen; Skip=skip; Browser=browser;
        }
        internal string Args {
            get { return "\"bridge.cjs\"" + (Screen?" --screen":"") + (Skip?" --skip-ads":""); }
        }
        internal void Save(string folder) {
            File.WriteAllLines(Path.Combine(folder,"options.txt"),
                new[] {Screen.ToString(), Skip.ToString(), Browser.ToString()});
        }
        internal static Options Read(string folder) {
            var lines=File.ReadAllLines(Path.Combine(folder,"options.txt"));
            if (lines.Length!=3) throw new InvalidDataException("Preferencias dañadas.");
            return new Options(bool.Parse(lines[0]), bool.Parse(lines[1]), bool.Parse(lines[2]));
        }
    }

    static class Probe
    {
        internal const int Port=38941;
        internal static bool Open(int port) {
            using(var client=new TcpClient(AddressFamily.InterNetwork)) {
                try {
                    if (!client.ConnectAsync(IPAddress.Loopback,port).Wait(4000))
                        throw new TimeoutException("El puerto local no respondió. Vuelve a intentarlo.");
                    return client.Connected;
                } catch(AggregateException e) {
                    if(e.GetBaseException() is SocketException) return false;
                    throw;
                } catch(SocketException) { return false; }
            }
        }
    }

    static class Deployment
    {
        const string NodeDigest="48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e";

        static string Hash(string file) {
            using(var sha=SHA256.Create())
            using(var input=File.OpenRead(file))
                return BitConverter.ToString(sha.ComputeHash(input)).Replace("-","").ToLowerInvariant();
        }
        internal static bool ValidNode(string dir) {
            string exe=Path.Combine(dir,"node.exe");
            return File.Exists(exe) && Hash(exe)==NodeDigest;
        }
        static void ExtractNode(Assembly resources,string dir) {
            if (!Environment.Is64BitOperatingSystem)
                throw new PlatformNotSupportedException("Se requiere Windows de 64 bits.");
            using(var input=resources.GetManifestResourceStream("Node.zip")) {
                if (input==null) throw new InvalidDataException("Falta Node integrado.");
                using(var zip=new ZipArchive(input,ZipArchiveMode.Read)) {
                    foreach (var name in new[]{"node.exe","NODE-LICENSE.txt"}) {
                        var file=zip.GetEntry(name);
                        if(file==null) throw new InvalidDataException("Falta "+name);
                        file.ExtractToFile(Path.Combine(dir,name));
                    }
                }
            }
            if (!ValidNode(dir)) throw new InvalidDataException("La copia de Node no coincide con su SHA-256.");
        }

        internal static string Ensure(string root,string previous,string host,Assembly resources) {
            var package=Package.Embedded(resources);
            var options=new Options(true,true,true);
            if(!string.IsNullOrEmpty(previous) && Directory.Exists(previous)) {
                string oldHost=Path.Combine(previous,"SalaTV.exe");
                if (File.Exists(Path.Combine(previous,"options.txt"))) options=Options.Read(previous);
                if (File.Exists(oldHost) && File.Exists(Path.Combine(previous,"options.txt")) &&
                    Hash(oldHost)==Hash(host) && ValidNode(previous) &&
                    package.Files.All(f=>File.Exists(Path.Combine(previous,f.Key)) &&
                    File.ReadAllBytes(Path.Combine(previous,f.Key)).SequenceEqual(f.Value))) return previous;
            }
            return Install(root,package,host,options,dir=>ExtractNode(resources,dir));
        }

        internal static string Install(string root, Package package, string host, Options options, Action<string> stageNode) {
            // Each installation is self-contained. No overwrites of a running
            // bridge, existing installations, or the original pairing directory.
            string dest=Path.Combine(root,package.Version+"-"+Guid.NewGuid().ToString("N").Substring(0,10));
            Directory.CreateDirectory(dest);
            try {
                foreach(var f in package.Files) File.WriteAllBytes(Path.Combine(dest,f.Key),f.Value);
                stageNode(dest);
                File.Copy(host,Path.Combine(dest,"SalaTV.exe"));
                options.Save(dest);
                var reread=Package.Read(dest);
                if (reread.Origin!=package.Origin || reread.Files.Any(f=>!f.Value.SequenceEqual(package.Files[f.Key]))
                    || Options.Read(dest).Args!=options.Args)
                    throw new IOException("No se pudo verificar la instalación.");
                return dest;
            } catch {
                try { Directory.Delete(dest,true); } catch (IOException) {}
                throw;
            }
        }
    }
}
