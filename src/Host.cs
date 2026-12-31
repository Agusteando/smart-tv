using System;
using System.Diagnostics;
using System.IO;
using System.Net.NetworkInformation;
using System.Threading;

namespace Sala
{
    enum StartResult { Started, Occupied }

    static class Host
    {
        internal static ProcessStartInfo Command(string dir,string runtime,string args) {
            var start=new ProcessStartInfo(runtime,args) {
                WorkingDirectory=dir, UseShellExecute=false, CreateNoWindow=true
            };
            // Launch directly, with no shell, preload hooks or inherited inspector options.
            start.EnvironmentVariables.Remove("NODE_OPTIONS");
            start.EnvironmentVariables.Remove("NODE_PATH");
            start.EnvironmentVariables["SALA_TV_HOSTED"]="1";
            return start;
        }
        internal static Process Spawn(string dir,string runtime,Options settings) {
            return Process.Start(Command(dir,runtime,settings.Args));
        }
        internal static void Preflight(string dir,string runtime) {
            var info=Command(dir,runtime,"--check bridge.cjs");
            info.RedirectStandardError=true;
            using(var proc=Process.Start(info)) {
                proc.BeginErrorReadLine();
                if(!proc.WaitForExit(15000)) {
                    if(!proc.HasExited) proc.Kill();
                    throw new TimeoutException("Node no pudo comprobar el puente a tiempo.");
                }
                if(proc.ExitCode!=0)
                    throw new InvalidDataException("Node no pudo validar bridge.cjs. Revisa la versión de Node y tu copia de Sala TV.");
            }
        }

        internal static StartResult Start(int port,Func<Process> launch) {
            if (Probe.Open(port)) return StartResult.Occupied;
            var child=launch();
            for (int i=0;i<100;i++) {
                if (child.WaitForExit(200))
                    throw new InvalidOperationException("El puente terminó con código "+child.ExitCode+". Revisa Node y la carpeta TVRemote.");
                if (Probe.Open(port) && !child.HasExited) return StartResult.Started;
            }
            throw new TimeoutException("El puente no confirmó el puerto local. Comprueba la conexión y abre Sala TV desde Inicio.");
        }

        internal static void Browser(string origin) {
            for(int i=0;i<15 && !NetworkInterface.GetIsNetworkAvailable();i++) Thread.Sleep(1000);
            Process.Start(new ProcessStartInfo(origin){UseShellExecute=true});
        }

        internal static StartResult Run(string dir,bool openBrowser) {
            var package=Package.Read(dir);
            var settings=Options.Read(dir);
            var runtime=Path.Combine(dir,"node.exe");
            using(var gate=new Mutex(false,@"Local\SalaTV.SignIn.Port38941")) {
                try {
                    if (!gate.WaitOne(0)) return StartResult.Occupied;
                } catch(AbandonedMutexException) { }
                try {
                    var result=Start(Probe.Port,()=>Spawn(dir,runtime,settings));
                    if(result==StartResult.Started) {
                        Log("Puerto local disponible. Versión "+package.Version);
                        if(openBrowser) Browser(package.Origin);
                    } else {
                        Log("Puerto ocupado. No se inició otra copia.");
                    }
                    return result;
                } finally { gate.ReleaseMutex(); }
            }
        }
        internal static void Log(string message) {
            try {
                Directory.CreateDirectory(Links.Root);
                string path=Path.Combine(Links.Root,"inicio.log");
                if (File.Exists(path) && new FileInfo(path).Length>65536) File.Delete(path);
                File.AppendAllText(path,DateTime.Now.ToString("s")+" "+message+Environment.NewLine);
            } catch(IOException) {} catch(UnauthorizedAccessException) {}
        }
    }
}
