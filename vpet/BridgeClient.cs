using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace VPet.Plugin.OpenChamber;

public sealed class BridgeClient
{
    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
    };

    public static async Task<Health> CheckAsync(CancellationToken cancellationToken = default)
    {
        var bridge = ReadBridge();
        if (bridge == null)
        {
            return new Health(false, "先打开 OpenChamber，并启用 VPet 扩展。");
        }

        try
        {
            using var client = Create(bridge, TimeSpan.FromSeconds(3));
            using var response = await client.GetAsync("/vpet/health", cancellationToken);
            if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
            {
                return new Health(false, "和扩展对不上暗号了，重启一下 OpenChamber 试试。");
            }

            if (!response.IsSuccessStatusCode)
            {
                return new Health(false, "扩展服务没有响应。");
            }

            return new Health(true, "OpenChamber 扩展在线。");
        }
        catch (Exception)
        {
            return new Health(false, "扩展服务没有响应。先确认 OpenChamber 正在这台电脑上运行。");
        }
    }

    public static async Task<ChatResult> ChatAsync(ChatRequest request, CancellationToken cancellationToken = default)
    {
        var bridge = ReadBridge();
        if (bridge == null)
        {
            return ChatResult.Fail("先打开 OpenChamber，并启用 VPet 扩展。");
        }

        try
        {
            using var client = Create(bridge, TimeSpan.FromSeconds(150));
            using var body = new StringContent(JsonSerializer.Serialize(request, Json), Encoding.UTF8, "application/json");
            using var response = await client.PostAsync("/vpet/chat", body, cancellationToken);
            var payload = await ReadPayload(response);
            if (response.IsSuccessStatusCode && !string.IsNullOrWhiteSpace(payload.Reply))
            {
                return ChatResult.Ok(payload.Reply);
            }

            return ChatResult.Fail(payload.Error ?? Fallback(response.StatusCode));
        }
        catch (TaskCanceledException)
        {
            return ChatResult.Fail("想太久了，这回先不说了。");
        }
        catch (Exception)
        {
            return ChatResult.Fail("扩展服务没有响应。先确认 OpenChamber 正在这台电脑上运行。");
        }
    }

    public static async Task PushSettingsAsync(string persona)
    {
        var bridge = ReadBridge();
        if (bridge == null) return;
        try
        {
            using var client = Create(bridge, TimeSpan.FromSeconds(5));
            using var body = new StringContent(
                JsonSerializer.Serialize(new SettingsRequest(persona), Json),
                Encoding.UTF8,
                "application/json");
            await client.PostAsync("/vpet/settings", body);
        }
        catch (Exception)
        {
            // The next chat sends the persona again.
        }
    }

    public static async Task ResetAsync()
    {
        var bridge = ReadBridge();
        if (bridge == null)
        {
            throw new InvalidOperationException("先打开 OpenChamber，并启用 VPet 扩展。");
        }

        using var client = Create(bridge, TimeSpan.FromSeconds(10));
        using var response = await client.PostAsync("/vpet/reset", new StringContent("{}", Encoding.UTF8, "application/json"));
        if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
        {
            throw new InvalidOperationException("和扩展对不上暗号了，重启一下 OpenChamber 试试。");
        }

        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException("扩展服务没有响应。");
        }
    }

    private static BridgeFile? ReadBridge()
    {
        try
        {
            if (!File.Exists(OpenChamberPlugin.BridgeFile)) return null;
            var parsed = JsonSerializer.Deserialize<BridgeFile>(File.ReadAllText(OpenChamberPlugin.BridgeFile), Json);
            if (parsed == null || parsed.Port <= 0 || string.IsNullOrWhiteSpace(parsed.Token)) return null;
            return parsed;
        }
        catch (Exception)
        {
            return null;
        }
    }

    private static HttpClient Create(BridgeFile bridge, TimeSpan timeout)
    {
        var client = new HttpClient
        {
            BaseAddress = new Uri($"http://127.0.0.1:{bridge.Port}"),
            Timeout = timeout,
        };
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", bridge.Token);
        return client;
    }

    private static async Task<ChatPayload> ReadPayload(HttpResponseMessage response)
    {
        var raw = await response.Content.ReadAsStringAsync();
        if (string.IsNullOrWhiteSpace(raw)) return new ChatPayload(null, null);
        try
        {
            return JsonSerializer.Deserialize<ChatPayload>(raw, Json) ?? new ChatPayload(null, null);
        }
        catch (JsonException)
        {
            return new ChatPayload(null, null);
        }
    }

    private static string Fallback(System.Net.HttpStatusCode status) => status switch
    {
        System.Net.HttpStatusCode.Unauthorized => "和扩展对不上暗号了，重启一下 OpenChamber 试试。",
        System.Net.HttpStatusCode.TooManyRequests => "聊得太快，稍后再试",
        _ => "没能说上话。",
    };

    private sealed record BridgeFile(int Port, string Token);

    private sealed record ChatPayload(string? Reply, string? Error);

    public sealed record ChatRequest(string Text, string PetName, string Mode, int Likability, string Persona, bool IncludeRecentWork);

    public sealed record SettingsRequest(string Persona);

    public readonly record struct Health(bool Online, string Message);

    public readonly record struct ChatResult(bool Success, string Text)
    {
        public static ChatResult Ok(string text) => new(true, text);
        public static ChatResult Fail(string text) => new(false, text);
    }
}
