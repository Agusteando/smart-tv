using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;

namespace Sala
{
    // Standard per-user shortcuts. No service, registry edits, or elevated privileges.
    static class Links
    {
        internal static readonly string Root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),@"Programs\SalaTV");
        static string Shortcut(Environment.SpecialFolder folder) {
            var dir=Environment.GetFolderPath(folder,Environment.SpecialFolderOption.Create);
            if (string.IsNullOrEmpty(dir)) throw new IOException("Windows no encontró la carpeta de accesos directos.");
            return Path.Combine(dir,"Sala TV Bridge.lnk");
        }
        internal static string Menu { get {return Shortcut(Environment.SpecialFolder.Programs);} }
        internal static string Startup { get {return Shortcut(Environment.SpecialFolder.Startup);} }
        static object Call(object obj,string method,BindingFlags mode,params object[] args) {
            return obj.GetType().InvokeMember(method,mode,null,obj,args);
        }
        internal static string Access(string link,string target,string args) {
            var shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell",true));
            object shortcut=null;
            try {
                shortcut=Call(shell,"CreateShortcut",BindingFlags.InvokeMethod,link);
                if(target!=null) {
                    Call(shortcut,"TargetPath",BindingFlags.SetProperty,target);
                    Call(shortcut,"Arguments",BindingFlags.SetProperty,args);
                    Call(shortcut,"WorkingDirectory",BindingFlags.SetProperty,Path.GetDirectoryName(target));
                    Call(shortcut,"Description",BindingFlags.SetProperty,"Sala TV · puente local");
                    Call(shortcut,"Save",BindingFlags.InvokeMethod);
                }
                var value=(string)Call(shortcut,"TargetPath",BindingFlags.GetProperty);
                var arguments=(string)Call(shortcut,"Arguments",BindingFlags.GetProperty);
                if(!string.Equals(arguments,args,StringComparison.Ordinal))
                    throw new IOException("El acceso de Sala TV tiene argumentos inesperados.");
                return value;
            } finally {
                if(shortcut!=null) Marshal.FinalReleaseComObject(shortcut);
                Marshal.FinalReleaseComObject(shell);
            }
        }
        internal static bool Managed(string path) {
            if(string.IsNullOrEmpty(path)) return false;
            var parent=Directory.GetParent(Path.GetFullPath(path));
            return parent!=null && string.Equals(parent.FullName,Root,StringComparison.OrdinalIgnoreCase);
        }
        internal static string ReadDir(string link,string args) {
            if(!File.Exists(link)) return null;
            string target=Access(link,null,args);
            string dir=Path.GetDirectoryName(target);
            if(!Managed(dir) || !string.Equals(Path.GetFileName(target),"SalaTV.exe",StringComparison.OrdinalIgnoreCase))
                throw new IOException("Existe un acceso directo ajeno con el nombre Sala TV Bridge. No se modificó.");
            return dir;
        }
        internal static string Current() {return ReadDir(Menu,"") ?? ReadDir(Startup,"--start");}

        static void Restore(string file,byte[] old) {
            if(old==null) File.Delete(file);
            else File.WriteAllBytes(file,old);
        }
        internal static void Transaction(string menu,string startup,Action apply) {
            byte[] prevMenu=File.Exists(menu)?File.ReadAllBytes(menu):null;
            byte[] prevStartup=File.Exists(startup)?File.ReadAllBytes(startup):null;
            try {apply();}
            catch {
                Restore(menu,prevMenu);
                Restore(startup,prevStartup);
                throw;
            }
        }
        internal static StartResult Activate(string dir,bool signIn) {
            if(!Managed(dir)) throw new InvalidOperationException("Ubicación de instalación no válida.");
            string exe=Path.Combine(dir,"SalaTV.exe");
            if(!File.Exists(exe)) throw new FileNotFoundException("Falta SalaTV.exe");
            string menu=Menu, startup=Startup;
            ReadDir(menu,""); ReadDir(startup,"--start");
            Host.Preflight(dir,Path.Combine(dir,"node.exe"));
            StartResult result=StartResult.Occupied;
            Transaction(menu,startup,delegate {
                Access(menu,exe,"");
                if(signIn) Access(startup,exe,"--start");
                else File.Delete(startup);
                if(!string.Equals(ReadDir(menu,""),dir,StringComparison.OrdinalIgnoreCase) ||
                   !string.Equals(ReadDir(startup,"--start"),signIn?dir:null,StringComparison.OrdinalIgnoreCase))
                    throw new IOException("Windows no confirmó los accesos directos.");
                result=Host.Run(dir,false);
            });
            return result;
        }
    }
}
