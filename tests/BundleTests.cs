using System;
using System.IO;
using System.Linq;
using System.Reflection;
using Sala;

// Read the actual resources from the final EXE. Never run Windows Node, change
// shortcuts or connect to any real TV during a package test.
class BundleTests {
    static void Check(bool ok,string label) {
        if(!ok) throw new Exception(label);
        Console.WriteLine("PASS  "+label);
    }
    static void Main(string[] args) {
        var exe=Path.GetFullPath(args[0]);
        var assembly=Assembly.LoadFile(exe);
        string root=Path.GetFullPath(args[1]);
        var package=Package.Embedded(assembly);
        Check(package.Files.Count==21 && package.Files.ContainsKey("panel.cjs"),"embedded 21 runtime files including panel");
        Check(!package.Origin.Contains("sample.example"),"personal deployment origin");
        string installed=Deployment.Ensure(root,null,exe,assembly);
        var options=Options.Read(installed);
        Check(options.Screen && options.Skip && options.Browser,"one-step profile, no setup dialog");
        Check(File.Exists(Path.Combine(installed,"NODE-LICENSE.txt")) && Deployment.ValidNode(installed),"bundled Node runtime hash and notices");
        Check(Package.Read(installed).Origin==package.Origin,"private origin survives installation");
        Check(Host.Command(installed,"node","").EnvironmentVariables["SALA_TV_HOSTED"]=="1","host handles browser launch once");
        new Options(false,true,false).Save(installed);
        string again=Deployment.Ensure(root,installed,exe,assembly);
        Check(again==installed && Directory.GetDirectories(root).Length==1,"same build can run twice without a duplicate installation");
        Check(!Options.Read(again).Screen && !Options.Read(again).Browser,"manual preferences survive repeated launch");
        File.Delete(Path.Combine(again,"panel.cjs"));
        var fixedDir=Deployment.Ensure(root,again,exe,assembly);
        Check(fixedDir!=again && Package.Read(fixedDir).Files.ContainsKey("panel.cjs"),"automatic recovery of incomplete installation");
        Check(!Options.Read(fixedDir).Screen && Options.Read(fixedDir).Skip,"repair preserves preferences");
        Console.WriteLine("INSTALL="+fixedDir);
    }
}
