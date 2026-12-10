using VPet_Simulator.Core;
using VPet_Simulator.Windows.Interface;

namespace VPet.Plugin.OpenChamber;

public class OpenChamberTalkAPI : TalkBox
{
    private readonly OpenChamberPlugin plugin;

    public OpenChamberTalkAPI(OpenChamberPlugin plugin) : base(plugin)
    {
        this.plugin = plugin;
    }

    public override string APIName => "OpenChamber";

    public override async void Responded(string content)
    {
        if (string.IsNullOrWhiteSpace(content)) return;
        DisplayThink();
        Dispatcher.Invoke(() => IsEnabled = false);
        try
        {
            var save = plugin.MW.Core.Save;
            if (save == null)
            {
                DisplayThinkToSayRnd("还没准备好。", "");
                return;
            }
            var result = await BridgeClient.ChatAsync(new BridgeClient.ChatRequest(
                content.Trim(),
                save.Name,
                Describe(save.Mode),
                (int)save.Likability,
                plugin.Persona,
                plugin.IncludeRecentWork));
            DisplayThinkToSayRnd(string.IsNullOrWhiteSpace(result.Text) ? "……" : result.Text, "");
        }
        catch (Exception ex)
        {
            DisplayThinkToSayRnd("没能说上话。\n" + ex.Message, "");
        }
        finally
        {
            Dispatcher.Invoke(() => IsEnabled = true);
        }
    }

    public override void Setting() => plugin.Setting();

    private static string Describe(IGameSave.ModeType mode) => mode switch
    {
        IGameSave.ModeType.Happy => "开心",
        IGameSave.ModeType.PoorCondition => "状态不好",
        IGameSave.ModeType.Ill => "生病",
        _ => "普通",
    };
}
