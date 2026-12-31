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
[assembly: AssemblyVersion("1.1.0.0")]

namespace Sala
{
    static class Program
    {
        [STAThread]
        static void Main(string[] args) {
            bool signIn=args.Length==1 && args[0]=="--start";
            try {
                string host=Assembly.GetExecutingAssembly().Location;
                string here=Path.GetDirectoryName(host);
                if (signIn) {
                    if (Links.Managed(here) &&
                        string.Equals(here,Links.ReadDir(Links.Startup,"--start"),StringComparison.OrdinalIgnoreCase))
                        Host.Run(here,Options.Read(here).Browser);
                    return;
                }

                bool first;
                using(var mutex=new Mutex(true,@"Local\SalaTV.Installer",out first)) {
                    if(!first) return;
                    string previous=Links.Current();
                    if(Links.Managed(here) && string.Equals(previous,here,StringComparison.OrdinalIgnoreCase)) {
                        // Only opening the installed Start menu entry shows preferences.
                        Application.EnableVisualStyles();
                        Application.SetCompatibleTextRenderingDefault(false);
                        Application.Run(new Settings(here));
                        return;
                    }
                    string dest=Deployment.Ensure(Links.Root,previous,host,Assembly.GetExecutingAssembly());
                    bool automatic=previous==null || !File.Exists(Links.Menu) || File.Exists(Links.Startup);
                    StartResult result;
                    try {
                        result=Links.Activate(dest,automatic);
                    } catch {
                        if(!string.Equals(previous,dest,StringComparison.OrdinalIgnoreCase)) {
                            try {Directory.Delete(dest,true);} catch(IOException) {} catch(UnauthorizedAccessException) {}
                        }
                        throw;
                    }
                    Host.Log("Instalación comprobada. Inicio automático "+(automatic?"activado.":"desactivado."));
                    if(result==StartResult.Started && Options.Read(dest).Browser)
                        Host.Browser(Package.Read(dest).Origin);
                }
            } catch(Exception e) {
                Host.Log("Error de inicio: "+e.GetBaseException().GetType().Name+" - "+e.GetBaseException().Message);
                // Never block sign-in. Only surface a failure on an explicit launch.
                if(!signIn) MessageBox.Show(e.GetBaseException().Message,"Sala TV",MessageBoxButtons.OK,MessageBoxIcon.Error);
            }
        }
    }

    sealed class Settings : Form
    {
        readonly CheckBox auto=new CheckBox{Text="Iniciar el puente al entrar en Windows"};
        readonly CheckBox browser=new CheckBox{Text="Abrir la pestaña de Sala TV al iniciar el puente"};
        readonly CheckBox screen=new CheckBox{Text="Permitir capturas del menú de la TV"};
        readonly CheckBox skip=new CheckBox{Text="Detectar y omitir anuncios en YouTube"};
        readonly Label status=new Label();
        readonly Button save=new Button{Text="Guardar cambios"}, open=new Button{Text="Abrir Sala TV"};
        readonly string current;
        bool busy;

        void Place(Control c,int x,int y,int w,int h) {
            c.SetBounds(x,y,w,h); Controls.Add(c);
        }

        internal Settings(string dir) {
            current=dir;
            var settings=Options.Read(current);
            auto.Checked=File.Exists(Links.Startup);
            browser.Checked=settings.Browser;
            screen.Checked=settings.Screen;
            skip.Checked=settings.Skip;
            Text="Sala TV Bridge";
            Font=new Font("Segoe UI",10);
            ForeColor=Color.FromArgb(20,43,67); BackColor=Color.White;
            AutoScaleDimensions=new SizeF(96,96); AutoScaleMode=AutoScaleMode.Dpi;
            FormBorderStyle=FormBorderStyle.FixedDialog; MaximizeBox=false;
            StartPosition=FormStartPosition.CenterScreen;
            ClientSize=new Size(560,384);
            Place(new Label{Text="Sala TV",Font=new Font("Segoe UI",21,FontStyle.Bold)},25,14,500,46);
            Place(new Label{Text="Inicio y permisos",Font=new Font(Font,FontStyle.Bold)},28,73,500,25);
            Place(auto,30,102,500,29);
            Place(browser,30,132,500,29);
            Place(screen,30,162,500,29);
            Place(skip,30,192,500,29);
            status.Text="Mantén abierta la pestaña de Sala TV con tu sesión iniciada. Los cambios se aplican al reiniciar el puente.";
            status.ForeColor=Color.FromArgb(0,102,105);
            Place(status,28,239,506,68);
            var folder=new LinkLabel{Text="Ver instalación",AutoSize=true};
            Place(folder,28,329,150,30);
            Place(open,206,315,154,44);
            Place(save,372,315,160,44);
            save.FlatStyle=FlatStyle.Flat; save.BackColor=status.ForeColor; save.ForeColor=Color.White;
            folder.LinkClicked+=(s,e)=>Process.Start(new ProcessStartInfo(Links.Root){UseShellExecute=true});
            open.Click+=async (s,e)=>await Apply(false);
            save.Click+=async (s,e)=>await Apply(true);
            FormClosing+=(s,e)=>{if(busy && e.CloseReason==CloseReason.UserClosing) e.Cancel=true;};
        }

        async Task Apply(bool update) {
            busy=true;
            foreach(Control c in Controls) c.Enabled=false;
            try {
                if(update) {
                    var before=Options.Read(current);
                    bool signIn=auto.Checked;
                    try {
                        new Options(screen.Checked,skip.Checked,browser.Checked).Save(current);
                        await Task.Run(()=>Links.Activate(current,signIn));
                    } catch {before.Save(current); throw;}
                    status.Text="Preferencias guardadas. Los permisos se aplican al reiniciar el puente.";
                } else {
                    await Task.Run(delegate {
                        if(Host.Run(current,true)==StartResult.Occupied) Host.Browser(Package.Read(current).Origin);
                    });
                    status.Text="Comprueba la conexión en la pestaña de Sala TV.";
                }
            } catch(Exception ex) {
                status.Text=ex.GetBaseException().Message;
            } finally {
                foreach(Control c in Controls) c.Enabled=true;
                busy=false;
            }
        }
    }
}
