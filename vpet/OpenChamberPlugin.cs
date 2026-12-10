using System.IO;
using System.Windows;
using System.Windows.Controls;
using LinePutScript;
using VPet_Simulator.Windows.Interface;

namespace VPet.Plugin.OpenChamber;

public class OpenChamberPlugin : MainPlugin
{
    public const string DefaultPersona = "你是一只黏人但嘴硬的桌宠，会关心主人今天在写什么，说话短、口语化。";

    public OpenChamberPlugin(IMainWindow mainwin) : base(mainwin)
    {
    }

    public override string PluginName => "OpenChamber";

    public string Persona
    {
        get => MW.Set["OpenChamber"].GetString("persona", DefaultPersona) ?? DefaultPersona;
        set => MW.Set["OpenChamber"][(gstr)"persona"] = value;
    }

    public bool IncludeRecentWork
    {
        get => !MW.Set["OpenChamber"][(gbol)"norecent"];
        set => MW.Set["OpenChamber"][(gbol)"norecent"] = !value;
    }

    public override void LoadPlugin()
    {
        MW.TalkAPI.Add(new OpenChamberTalkAPI(this));
        var menuItem = new MenuItem
        {
            Header = "OpenChamber",
            HorizontalContentAlignment = HorizontalAlignment.Center,
        };
        menuItem.Click += (_, _) => Setting();
        MW.Main.ToolBar.MenuMODConfig.Items.Add(menuItem);
    }

    public override void Setting()
    {
        new WinSetting(this).ShowDialog();
    }

    public static string BridgeFile =>
        Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            ".local",
            "state",
            "vpet-openchamber",
            "bridge.json");
}
