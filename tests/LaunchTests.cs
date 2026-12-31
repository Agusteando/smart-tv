using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Diagnostics;
using Sala;

class LaunchTests {
    static void Check(bool value,string name) {
        if(!value) throw new Exception(name);
        Console.WriteLine("PASS  "+name);
    }
    static void Main(string[] args) {
        string root=Path.Combine(Path.GetTempPath(),"Sala TV offline "+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        string fixture=Path.Combine(root,"bridge.cjs");
        Process instance=null;
        var listener=new TcpListener(IPAddress.Loopback,0);
        try {
            listener.Start();
            int port=((IPEndPoint)listener.LocalEndpoint).Port;
            int launches=0;
            Func<Process> spawn=delegate {launches++; return instance=Host.Spawn(root,args[0],new Options(true,true,false));};
            Check(Host.Start(port,spawn)==StartResult.Occupied && launches==0,"no launch over an occupied port");
            listener.Stop();
            File.WriteAllText(fixture,"require('fs').writeFileSync('flags.txt',process.argv.slice(2).join(' '));"+
                "require('net').createServer(s=>s.end()).listen("+port+",'127.0.0.1');setTimeout(()=>process.exit(),15000);");
            Host.Preflight(root,args[0]);
            Check(!File.Exists(Path.Combine(root,"flags.txt")),"syntax preflight does not execute script");
            Check(Host.Start(port,spawn)==StartResult.Started,"real Node child in a path with spaces");
            Check(File.ReadAllText(Path.Combine(root,"flags.txt"))=="--screen --skip-ads","exact working folder and configuration");
            Check(Host.Start(port,spawn)==StartResult.Occupied && launches==1,"second launch does not duplicate the bridge");
            instance.Kill();
            instance.WaitForExit();
            File.WriteAllText(fixture,"process.exit(42);");
            bool failed=false;
            try {Host.Start(port,spawn);} catch(InvalidOperationException ex) {failed=ex.Message.Contains("42");}
            Check(failed,"exit code surfaced instead of false success");
            File.WriteAllText(fixture,"const broken = ;");
            bool rejected=false;
            try { Host.Preflight(root,args[0]); } catch(InvalidDataException) {rejected=true;}
            Check(rejected,"preflight rejects invalid bridge before registering shortcuts");
        } finally {
            listener.Stop();
            if(instance!=null && !instance.HasExited) {instance.Kill();instance.WaitForExit();}
            Directory.Delete(root,true);
        }
    }
}
