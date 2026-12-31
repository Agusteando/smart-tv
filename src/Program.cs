using System;
using System.Drawing;
using System.IO;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Reflection;

[assembly: AssemblyTitle("Sala TV Bridge")]
[assembly: AssemblyProduct("Sala TV")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace Sala
{
    static class Program
    {
        internal static string Here { get { return Path.GetDirectoryName(Application.ExecutablePath); } }
        [STAThread]
        static void Main(string[] args) {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try {
                if (args.Length==1 && args[0]=="--start") {
                    if (!Links.Managed(Here) ||
                        !string.Equals(Here,Links.ReadDir(Links.Startup,"--start"),StringComparison.OrdinalIgnoreCase))
                        return;
                    if (Host.Run(Here,Options.Read(Here).Browser)==StartResult.Occupied)
                        Host.Log("Revisa el puerto 38941 si el control no está disponible.");
                    return;
                }
                bool first;
                using (var mutex=new Mutex(true,@"Local\SalaTV.Installer",out first)) {
                    if (!first) {
                        MessageBox.Show("Ya hay una ventana de Sala TV abierta.","Sala TV");
                        return;
                    }
                    Application.Run(new Setup());
                }
            } catch(Exception ex) {
                Host.Log("Error de inicio: "+ex.GetType().Name);
                MessageBox.Show(ex.GetBaseException().Message+"\n\nAbre Sala TV Bridge desde Inicio para revisar la instalación.",
                    "Sala TV",MessageBoxButtons.OK,MessageBoxIcon.Warning);
            }
        }
    }

    sealed class Setup : Form
    {
        readonly TextBox source=new TextBox{ReadOnly=true};
        readonly Label runtime=new Label(), description=new Label(), status=new Label();
        readonly CheckBox auto=new CheckBox{Text="Iniciar el puente al entrar en Windows",Checked=true};
        readonly CheckBox browser=new CheckBox{Text="Abrir la pestaña privada de Sala TV al iniciar el puente",Checked=true};
        readonly CheckBox screen=new CheckBox{Text="Permitir capturas del menú de la TV"};
        readonly CheckBox skip=new CheckBox{Text="Permitir la detección local de Omitir anuncio en YouTube"};
        readonly Button browse=new Button{Text="Buscar…"}, install=new Button{Text="Instalar"}, open=new Button{Text="Abrir Sala TV"};
        readonly LinkLabel folder=new LinkLabel{Text="Ver instalación",AutoSize=true};
        Discovery found=new Discovery();
        string current;
        bool busy, installedHere;
        readonly Color navy=Color.FromArgb(20,43,67), accent=Color.FromArgb(0,102,105);

        void Place(Control c,int x,int y,int w,int h) {
            c.SetBounds(x,y,w,h); Controls.Add(c);
        }
        void LabelAt(string text,int y,bool bold) {
            Place(new Label{Text=text,Font=new Font(Font,bold?FontStyle.Bold:FontStyle.Regular)},30,y,557,24);
        }
        internal Setup() {
            Text="Sala TV Bridge";
            Font=new Font("Segoe UI",10);
            ForeColor=navy; BackColor=Color.White;
            AutoScaleDimensions=new SizeF(96,96); AutoScaleMode=AutoScaleMode.Dpi;
            FormBorderStyle=FormBorderStyle.FixedDialog; MaximizeBox=false;
            StartPosition=FormStartPosition.CenterScreen;
            ClientSize=new Size(622,555);
            Place(new Label{Text="Sala TV",Font=new Font("Segoe UI",21,FontStyle.Bold)},27,16,550,48);
            description.Text="Buscando tu puente en este equipo…";
            Place(description,30,70,565,48);
            LabelAt("Puente de origen",122,true);
            Place(source,30,150,452,30);
            Place(browse,489,146,103,35);
            Place(runtime,30,187,562,43);
            LabelAt("Inicio y permisos",236,true);
            Place(auto,32,263,555,27);
            Place(browser,32,291,555,27);
            Place(screen,32,319,555,27);
            Place(skip,32,347,555,27);
            LabelAt("Para controlar la TV, deja abierta la pestaña con tu sesión iniciada.",386,false);
            Place(status,30,419,565,61);
            status.ForeColor=accent;
            Place(folder,30,503,155,34);
            Place(open,263,490,152,44);
            Place(install,427,490,164,44);
            install.FlatStyle=FlatStyle.Flat; install.BackColor=accent; install.ForeColor=Color.White;
            browse.Click+=(s,e)=>Pick();
            install.Click+=async (s,e)=>await Save();
            open.Click+=async (s,e)=>await Open();
            folder.LinkClicked+=(s,e)=>Process.Start(new ProcessStartInfo(Links.Root){UseShellExecute=true});
            Shown+=async (s,e)=>await Init();
            FormClosing+=(s,e)=>{if(busy && e.CloseReason==CloseReason.UserClosing) e.Cancel=true;};
            State(true);
        }

        void State(bool waiting) {
            busy=waiting;
            bool installed=current!=null && Directory.Exists(current);
            browse.Enabled=!busy;
            open.Visible=folder.Visible=installed;
            open.Enabled=folder.Enabled=!busy;
            install.Enabled=!busy && found.Bundle!=null;
            auto.Enabled=browser.Enabled=screen.Enabled=skip.Enabled=!busy;
            UseWaitCursor=busy;
            install.Text=installed?"Guardar cambios":"Instalar";
        }
        void Display() {
            var p=found.Bundle;
            source.Text=p==null?"":p.Source;
            if(p!=null) source.Select(source.Text.Length,0);
            description.Text=p==null
                ?"Elige el ZIP de Sala TV 2.10.1 o su archivo Sala-TV.cmd. Solo usa tu copia de confianza."
                :"Versión "+p.Version+"   ·   "+new Uri(p.Origin).Host+"\nComprueba que la ruta y el sitio corresponden a tu puente de confianza.";
            runtime.Text=found.Node==null
                ?"Se descargará Node.js 24.24.0 de nodejs.org y se verificará su SHA-256."
                :"Se copiará Node.js desde "+found.Node;
        }
        async Task Init() {
            try {
                current=Links.Current();
                if (current!=null) auto.Checked=File.Exists(Links.Startup);
                string here=Program.Here;
                found=await Task.Run(()=>Discovery.Find(here,current));
                browser.Checked=found.Settings.Browser;
                screen.Checked=found.Settings.Screen;
                skip.Checked=found.Settings.Skip;
                Display();
                status.Text=found.FoundRunning?"Puente en ejecución detectado. Se conservarán los permisos seleccionados.":
                    "Se guarda en tu perfil de Windows. No se modifican tus claves de emparejamiento.";
            } catch(Exception ex) { Error(ex); }
            finally {State(false);}
        }
        void Pick() {
            using(var pick=new OpenFileDialog{Title="Selecciona tu copia de Sala TV",
                Filter="Sala TV|*.zip;bridge.cjs;Sala-TV.cmd|Todos los archivos|*.*"}) {
                if(pick.ShowDialog()!=DialogResult.OK) return;
                try {
                    found.Bundle=Package.Read(pick.FileName);
                    screen.Checked=skip.Checked=false;
                    status.Text="Confirma los permisos para esta copia.";
                    Display();
                } catch(Exception e) {Error(e);}
                State(false);
            }
        }
        void Error(Exception e) {
            Host.Log("Error de configuración: "+e.GetType().Name);
            status.Text="No se pudo completar la operación.";
            MessageBox.Show(this,e.GetBaseException().Message,"Sala TV",MessageBoxButtons.OK,MessageBoxIcon.Warning);
        }
        async Task Save() {
            State(true);
            try {
                var settings=new Options(screen.Checked,skip.Checked,browser.Checked);
                bool same=current!=null && string.Equals(found.Bundle.Source,current,StringComparison.OrdinalIgnoreCase)
                    && File.Exists(Path.Combine(current,"node.exe")) &&
                    (installedHere || string.Equals(Program.Here,current,StringComparison.OrdinalIgnoreCase));
                bool signIn=auto.Checked;
                StartResult result;
                if(same) {
                    var previous=Options.Read(current);
                    try {
                        settings.Save(current);
                        result=await Task.Run(()=>Links.Activate(current,signIn));
                    } catch {previous.Save(current); throw;}
                } else {
                    status.Text=found.Node==null?"Descargando y verificando Node.js…":"Copiando y verificando archivos…";
                    string exe=Application.ExecutablePath;
                    var dest=await Task.Run(()=>Deployment.Install(Links.Root,found.Bundle,found.Node,exe,settings));
                    try {result=await Task.Run(()=>Links.Activate(dest,signIn));}
                    catch { Directory.Delete(dest,true); throw; }
                    current=dest;
                    installedHere=true;
                }
                found.Bundle=Package.Read(current);
                found.Node=Path.Combine(current,"node.exe");
                Display();
                string note=auto.Checked?"Inicio automático activado.":"Inicio automático desactivado.";
                Host.Log(note);
                if(result==StartResult.Started && settings.Browser) {
                    try {await Task.Run(()=>Host.Browser(found.Bundle.Origin));}
                    catch(Exception) {
                        status.Text=note+" Puente iniciado. Abre el sitio de Sala TV en tu navegador.";
                        Host.Log("No se pudo abrir el navegador.");
                        return;
                    }
                }
                status.Text=note+(result==StartResult.Occupied
                    ?" El puerto 38941 ya estaba en uso. Los cambios se aplicarán al próximo inicio del puente."
                    :" El puente está escuchando. Puedes cerrar esta ventana.");
                install.Text="Guardar cambios";
            } catch(Exception ex) {Error(ex);}
            finally {State(false);}
        }
        async Task Open() {
            State(true);
            try {
                if(await Task.Run(()=>Host.Run(current,true))==StartResult.Occupied) {
                    Host.Browser(Package.Read(current).Origin);
                    status.Text="El puerto 38941 ya estaba en uso. Comprueba la conexión en la pestaña de Sala TV.";
                } else status.Text="Puente iniciado. Comprueba la conexión en la pestaña de Sala TV.";
            } catch(Exception ex) {Error(ex);}
            finally {State(false);}
        }
    }
}
