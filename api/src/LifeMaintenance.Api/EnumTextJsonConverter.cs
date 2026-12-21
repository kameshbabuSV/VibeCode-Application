using System.Text.Json;
using System.Text.Json.Serialization;
using LifeMaintenance.Core;

namespace LifeMaintenance.Api;

/// <summary>Writes enums as the web app spells them ("half-yearly", "credit-card", "INR").</summary>
public class EnumTextJsonConverterFactory : JsonConverterFactory
{
    public override bool CanConvert(Type t) => t.IsEnum;

    public override JsonConverter CreateConverter(Type t, JsonSerializerOptions o) =>
        (JsonConverter)Activator.CreateInstance(typeof(Converter<>).MakeGenericType(t))!;

    class Converter<T> : JsonConverter<T> where T : struct, Enum
    {
        public override T Read(ref Utf8JsonReader reader, Type t, JsonSerializerOptions o)
        {
            var text = reader.GetString() ?? throw new JsonException($"Expected a {typeof(T).Name}.");
            try { return EnumText.Parse<T>(text); }
            catch (FormatException e) { throw new JsonException(e.Message); }
        }

        public override void Write(Utf8JsonWriter writer, T value, JsonSerializerOptions o) => writer.WriteStringValue(EnumText.Format(value));
    }
}
