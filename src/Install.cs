using System;
using System.IO;
using System.Linq;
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
        internal const string NodeUrl="https://nodejs.org/dist/v24.24.0/win-x64/node.exe";
        const string NodeDigest="48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e";

        static void FetchNode(string path) {
            if (!Environment.Is64BitOperatingSystem)
                throw new PlatformNotSupportedException("La descarga integrada de Node requiere Windows de 64 bits.");
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            using(var web=new WebClient()) web.DownloadFile(NodeUrl,path);
            using(var sha=SHA256.Create())
            using(var input=File.OpenRead(path)) {
                string hash=BitConverter.ToString(sha.ComputeHash(input)).Replace("-","");
                if (!string.Equals(hash,NodeDigest,StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("La descarga de Node no coincide con el SHA-256 oficial.");
            }
        }

        internal static string Install(string root, Package package, string node, string host, Options options) {
            // Each installation is self-contained. No overwrites of a running
            // bridge, existing installations, or the original pairing directory.
            string dest=Path.Combine(root,package.Version+"-"+Guid.NewGuid().ToString("N").Substring(0,10));
            Directory.CreateDirectory(dest);
            try {
                foreach(var f in package.Files) File.WriteAllBytes(Path.Combine(dest,f.Key),f.Value);
                string runtime=Path.Combine(dest,"node.exe");
                if (node==null) FetchNode(runtime);
                else File.Copy(node,runtime);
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
