using System;
using System.IO;
using System.Linq;
using Sala;

class ArchiveTests {
    static void Main(string[] args) {
        var bundle=Package.Read(args[0]);
        if(bundle.Version!="2.10.1" || new Uri(bundle.Origin).Host.Split('.').Length < 4)
            throw new Exception("Real Sala TV 2.10.1 subdomain not detected");
        if(!bundle.Files.ContainsKey("panel.cjs")) throw new Exception("Missing panel.cjs");
        Console.WriteLine("PASS  import multi-label 2.10.1 origin and panel.cjs");
    }
}
