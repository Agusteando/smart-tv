using System;
using System.IO;
using System.IO.Compression;

using System.Linq;

using System.Net;
using System.Net.Sockets;

using Sala;

class Tests {
    static int count;
    static string root;
    static void Check(bool ok,string label) {
        if(!ok) throw new Exception(label);
        Console.WriteLine("PASS  "+label);
        count++;
    }
    static void Reject(Action f,string label) {
        try { f(); } catch(InvalidDataException) { Check(true,label); return; }
        throw new Exception("Should reject: "+label);
    }
    const string js = "const origin='https://sample.chatgpt.site', port=38941;\n"+
        "const config={release:'2.10.1'};require('./engine.cjs');";
    static void Zip(string path, string extra) {
        using(var z=ZipFile.Open(path,ZipArchiveMode.Create)){
            foreach(var file in Directory.GetFiles(root+"/source"))
                z.CreateEntryFromFile(file, "Sala-TV-2.10.1/"+Path.GetFileName(file));
            if(extra!=null) z.CreateEntry(extra);
        }
    }
    static void Main() {
        root=Path.Combine(Path.GetTempPath(),"Sala TV prueba ñ "+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root+"/source");
        try {
            string src=root+"/source", bridge=src+"/bridge.cjs", node=root+"/node.exe";
            File.WriteAllText(node,"fixture");
            foreach(string name in Package.Runtime) File.WriteAllText(src+"/"+name,"// test fixture");
            File.WriteAllText(bridge,js);
            File.WriteAllText(src+"/Sala-TV.cmd","exit");
            File.WriteAllText(src+"/session22.json","must not migrate");
            File.WriteAllText(src+"/other.cmd","exit");
            File.WriteAllText(src+"/token.key","must not migrate");
            var p=Package.Read(src);
            Check(p.Origin=="https://sample.chatgpt.site" && p.Version=="2.10.1","detect existing profile without public configuration");
            Check(Package.Read(src+"/Sala-TV.cmd").Origin==p.Origin,"accept the previous launcher as a selection");
            Check(Package.Read(bridge).Version==p.Version,"accept a manual bridge selection");
            Check(!p.Files.Keys.Any(n=>n.EndsWith(".cmd")||n=="session22.json"||n=="token.key"),"copy only runtime files");
            string good=root+"/Sala-TV-Windows-2.10.1.zip";
            Zip(good,null);
            Check(Package.Read(good).Files.Count==p.Files.Count,"import a nested release ZIP");
            var candidates=Discovery.Candidates(root,3).ToList();
            Check(candidates.Contains(Path.GetFullPath(good)),"locate a release archive next to the installer");
            Check(candidates.Contains(Path.GetFullPath(src)),"discover an extracted bridge under a generic folder");
            Check(Links.Managed(Path.Combine(Links.Root,"current")) && !Links.Managed(Links.Root+"-outside"),
                "only use a direct child of the per-user program directory");
            Zip(root+"/bad.zip","../../escape.cjs");
            Reject(()=>Package.Read(root+"/bad.zip"),"reject ZIP traversal");
            Zip(root+"/dup.zip","Sala-TV-2.10.1/BRIDGE.CJS");
            Reject(()=>Package.Read(root+"/dup.zip"),"reject ambiguous entry points");
            File.WriteAllText(bridge,js.Replace("sample.chatgpt.site","sample.chatgpt.site.example.org"));
            Reject(()=>Package.Read(src),"refuse an unrelated browser origin");
            File.WriteAllText(bridge,js.Replace("38941","8123"));
            Reject(()=>Package.Read(src),"reject an incompatible bridge port");
            File.WriteAllText(bridge,js+"require('./missing.cjs');");
            Reject(()=>Package.Read(src),"detect missing dependencies before install");
            File.WriteAllText(bridge,js);
            File.Delete(src+"/engine.cjs");
            Reject(()=>Package.Read(src),"reject a partial folder");
            string install=root+"/Installed Sala TV";
            var one=Deployment.Install(install,Package.Read(good),node,node,new Options(true,true,true));
            Check(Directory.Exists(one) && File.Exists(one+"/bridge.cjs") && File.Exists(one+"/node.exe"),"install local bridge and runtime");
            Check(File.Exists(one+"/SalaTV.exe"),"install the Windows host");
            Check(Options.Read(one).Args=="\"bridge.cjs\" --screen --skip-ads","preserve both opt-in flags");
            Check(Options.Read(one).Browser,"remember browser preference");
            var two=Deployment.Install(install,p,node,node,new Options(false,false,false));
            Check(one!=two && File.Exists(one+"/bridge.cjs"),"isolate updates and preserve previous installation");
            Check(Options.Read(two).Args=="\"bridge.cjs\"" && !Options.Read(two).Browser,"no implicit screen or skip permission");
            Check(new Options(true,false,false).Args=="\"bridge.cjs\" --screen","independent screen setting");
            Check(!new Options(false,true,false).Args.Contains("--screen"),"skip never grants screenshot access");
            File.Delete(good);
            Directory.Delete(src,true);
            File.Delete(node);
            Check(Package.Read(two).Origin==p.Origin && File.ReadAllText(two+"/node.exe")=="fixture","survive removal of original files");
            Check(Discovery.Script("\"C:\\Program Files\\node.exe\" \"C:\\Sala TV\\bridge.cjs\" --screen")==@"C:\Sala TV\bridge.cjs","handle quoted scripts with spaces");
            Check(Discovery.Script("node C:\\TV\\bridge.cjs --skip-ads")==@"C:\TV\bridge.cjs","handle simple paths");
            Check(Discovery.Script("node C:\\TV\\not-bridge.cjs")==null,"ignore unrelated scripts");
            Check(Discovery.Script("node .\\bridge.cjs")==null,"never guess relative working folders");
            Check(Discovery.HasFlag("node bridge.cjs --screen --skip-ads","--screen") && !Discovery.HasFlag("node bridge.cjs --screen-x","--screen"),"match exact flags");
            var listener=new TcpListener(IPAddress.Loopback,0);
            listener.Start();
            int port=((IPEndPoint)listener.LocalEndpoint).Port;
            Check(Probe.Open(port),"detect occupied loopback port");
            using(var conn=listener.AcceptTcpClient()) Check(conn.GetStream().ReadByte()==-1,"liveness probe sends no TV or session commands");
            listener.Stop();
            Check(!Probe.Open(port),"detect closed port");
            string menu=root+"/test-menu.lnk",startup=root+"/test-start.lnk";
            File.WriteAllText(menu,"original");
            Reject(()=>Links.Transaction(menu,startup,delegate {
                File.WriteAllText(menu,"new");
                File.WriteAllText(startup,"new");
                throw new InvalidDataException("simulated failure");
            }),"propagate startup failure");
            Check(File.ReadAllText(menu)=="original" && !File.Exists(startup),"restore old shortcuts after failed activation");
            Links.Transaction(menu,startup,delegate { File.WriteAllText(startup,"saved"); });
            Check(File.ReadAllText(startup)=="saved","keep verified shortcuts after successful activation");
            Check(Discovery.IsBridge("node.exe \"bridge.cjs\" --screen"),"recognize relative launches");
            if(Environment.OSVersion.Platform==PlatformID.Win32NT) {
                string stub=Path.Combine(root,"temporary.lnk");
                string exe=System.Reflection.Assembly.GetExecutingAssembly().Location;
                Links.Access(stub,exe,"--start");
                Check(string.Equals(Links.Access(stub,null,"--start"),exe,StringComparison.OrdinalIgnoreCase),
                    "Windows COM shortcut round trip in temporary directory");
            }
            Console.WriteLine("Passed: "+count);
        } finally {Directory.Delete(root,true);}
    }
}
