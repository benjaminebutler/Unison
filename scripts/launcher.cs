using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("Unison")]
[assembly: AssemblyProduct("Unison")]

/// <summary>Opens the packaged app, so it can be started from the project folder.</summary>
static class Launcher
{
    [STAThread]
    static void Main()
    {
        string app = Path.Combine(
            AppDomain.CurrentDomain.BaseDirectory, "out", "unison-win32-x64", "unison.exe");
        try
        {
            if (!File.Exists(app))
                throw new FileNotFoundException(
                    "The built app is missing. Run \"npm run exe\" in this folder to build it again.");
            var start = new ProcessStartInfo(app) { UseShellExecute = false };
            start.WorkingDirectory = Path.GetDirectoryName(app);
            Process.Start(start);
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "Unison", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
