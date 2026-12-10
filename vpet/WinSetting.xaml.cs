using System.Windows;

namespace VPet.Plugin.OpenChamber;

public partial class WinSetting : Window
{
    private readonly OpenChamberPlugin plugin;

    public WinSetting(OpenChamberPlugin plugin)
    {
        this.plugin = plugin;
        InitializeComponent();
        PersonaBox.Text = plugin.Persona;
        IncludeWork.IsChecked = plugin.IncludeRecentWork;
        Loaded += async (_, _) => await RefreshAsync();
    }

    private async void Refresh_Click(object sender, RoutedEventArgs e) => await RefreshAsync();

    private async Task RefreshAsync()
    {
        Status.Text = "正在检测…";
        var health = await BridgeClient.CheckAsync();
        Status.Text = health.Message;
    }

    private async void Save_Click(object sender, RoutedEventArgs e)
    {
        var persona = PersonaBox.Text.Trim();
        plugin.Persona = persona.Length == 0 ? OpenChamberPlugin.DefaultPersona : persona;
        plugin.IncludeRecentWork = IncludeWork.IsChecked == true;
        await BridgeClient.PushSettingsAsync(plugin.Persona);
        Status.Text = "已保存。";
    }

    private async void New_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            await BridgeClient.ResetAsync();
            Status.Text = "下一句会开始新的对话。";
        }
        catch (Exception ex)
        {
            Status.Text = ex.Message;
        }
    }
}
