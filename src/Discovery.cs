using System;
using System.IO;
using System.Linq;
using System.Management;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace Sala
{
    sealed class Discovery
    {
        internal Package Bundle;
        internal string Node;
        internal Options Settings=new Options(false,false,true);
        internal bool FoundRunning;
        internal static string Script(string command) {
            var script=Regex.Match(command, @"(?:^|\s)(?:""([A-Z]:\\[^""]*\\bridge\.cjs)""|([A-Z]:\\[^\s""]*\\bridge\.cjs))(?=\s|$)",RegexOptions.IgnoreCase);
            return script.Success ? script.Groups[1].Value+script.Groups[2].Value : null;
        }
        internal static bool HasFlag(string cmd,string flag) {
            return Regex.IsMatch(cmd,@"(?:^|\s)""?"+Regex.Escape(flag)+@"""?(?=\s|$)");
        }

        internal static string Local(string sub) {
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),sub);
        }
        static string[] Children(string path, bool folders, string glob) {
            if (string.IsNullOrWhiteSpace(path) || !Directory.Exists(path)) return new string[0];
            try {
                var list=folders ? Directory.EnumerateDirectories(path,glob) : Directory.EnumerateFiles(path,glob);
                return list.Where(x=>(File.GetAttributes(x)&FileAttributes.ReparsePoint)==0)
                    .Take(500).OrderByDescending(x=>File.GetLastWriteTimeUtc(x)).ToArray();
            } catch(IOException) {} catch(UnauthorizedAccessException) {}
            return new string[0];
        }
        internal static IEnumerable<string> Candidates(string dir,int depth) {
            if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) yield break;
            if (File.Exists(Path.Combine(dir,"bridge.cjs"))) yield return dir;
            if (depth>0) {
                foreach(var sub in Children(dir,true,"*")) {
                    var title=Path.GetFileName(sub);
                    bool relevant=Regex.IsMatch(title,@"sala|tv.?remote|smart.?tv|bridge|^tv$",RegexOptions.IgnoreCase);
                    if (!relevant && depth<3) continue;
                    foreach (var item in Candidates(sub,depth-1)) yield return item;
                }
            }
            foreach (var zip in Children(dir,false,"*Sala*TV*.zip")) yield return zip;
        }
        static IEnumerable<string> Roots(string here) {
            yield return here;
            string downloads=Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders",
                "{374DE290-123F-4565-9164-39C4925E467B}",null) as string;
            if (downloads!=null) yield return Environment.ExpandEnvironmentVariables(downloads);
            yield return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),"Downloads");
            yield return Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            yield return Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
            yield return Local("TVRemote");
        }
        static string FindRuntime(string dir,int depth) {
            if (string.IsNullOrWhiteSpace(dir)) return null;
            string file=Path.Combine(dir,"node.exe");
            if (UsableNode(file)) return file;
            if (depth>0) foreach (var sub in Children(dir,true,"*")) {
                var path=FindRuntime(sub,depth-1);
                if (path!=null) return path;
            }
            return null;
        }
        static bool UsableNode(string file) {
            if (!File.Exists(file)) return false;
            try {
                var info=FileVersionInfo.GetVersionInfo(file);
                return info.FileMajorPart>=18 && (info.ProductName??"").IndexOf("Node.js",StringComparison.OrdinalIgnoreCase)>=0;
            } catch (Exception) {return false;}
        }
        internal static bool IsBridge(string cmd) {
            return Regex.IsMatch(cmd,@"(?:^|[\s\\/""'])bridge\.cjs[""']?(?:\s|$)",RegexOptions.IgnoreCase);
        }
        // Query only this user's interactive session. No termination or modification.
        internal static IEnumerable<string[]> Running() {
            var matches=new List<string[]>();
            try {
                int session=Process.GetCurrentProcess().SessionId;
                using(var query=new ManagementObjectSearcher("SELECT CommandLine,ExecutablePath FROM Win32_Process WHERE Name='node.exe' AND SessionId="+session))
                using(var rows=query.Get())
                    foreach(ManagementObject proc in rows) using(proc) {
                        var cmd=proc["CommandLine"] as string;
                        var exe=proc["ExecutablePath"] as string;
                        if (cmd!=null && IsBridge(cmd)) matches.Add(new[]{cmd,exe});
                    }
            } catch(ManagementException) {} catch(UnauthorizedAccessException) {}
              catch(System.Runtime.InteropServices.COMException) {}
            return matches;
        }

        bool Select(string path) {
            if (path==null) return false;
            try { Bundle=Package.Read(path); return true; }
            catch(InvalidDataException) {} catch(IOException) {} catch(UnauthorizedAccessException) {}
            catch(ArgumentException) {} catch(NotSupportedException) {}
            return false;
        }

        internal static Discovery Find(string here,string installed) {
            var result=new Discovery();
            if (installed!=null && result.Select(installed)) {
                result.Settings=Options.Read(installed);
                result.Node=FindRuntime(installed,0);
            }
            if(result.Bundle==null) {
                foreach(var process in Running()) {
                    if (!result.Select(Script(process[0]))) continue;
                    result.FoundRunning=true;
                    result.Settings=new Options(HasFlag(process[0],"--screen"),HasFlag(process[0],"--skip-ads"),true);
                    if(UsableNode(process[1])) result.Node=process[1];
                    break;
                }
            }
            if(result.Bundle==null) {
                foreach(var root in Roots(here).Distinct(StringComparer.OrdinalIgnoreCase)) {
                    foreach(var file in Candidates(root,3)) {
                        if (!result.Select(file)) continue;
                        if(result.Bundle.Version=="2.10.1") break;
                    }
                    if(result.Bundle!=null && result.Bundle.Version=="2.10.1") break;
                }
            }
            if (result.Node==null)
                result.Node=FindRuntime(Local("TVRemote"),4) ??
                    FindRuntime(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"nodejs"),0) ??
                    FindRuntime(Local(@"Programs\nodejs"),0);
            return result;
        }
    }
}
