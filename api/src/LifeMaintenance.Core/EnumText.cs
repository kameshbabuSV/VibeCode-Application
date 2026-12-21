using System.Collections.Concurrent;
using System.Text;

namespace LifeMaintenance.Core;

/// <summary>
/// Enum ↔ text used by both the database and JSON: "HalfYearly" ↔ "half-yearly".
/// Currency codes keep their ISO spelling ("INR").
/// </summary>
public static class EnumText
{
    static readonly ConcurrentDictionary<Type, (Dictionary<string, object> Parse, Dictionary<object, string> Format)> Cache = new();

    static (Dictionary<string, object> Parse, Dictionary<object, string> Format) Maps(Type t) => Cache.GetOrAdd(t, type =>
    {
        var parse = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
        var format = new Dictionary<object, string>();
        foreach (var value in Enum.GetValues(type))
        {
            var name = Enum.GetName(type, value)!;
            var text = type == typeof(Entities.CurrencyCode) ? name : Kebab(name);
            format[value] = text;
            parse[text] = value;
            parse[name] = value; // accept PascalCase too
        }
        return (parse, format);
    });

    public static string Kebab(string pascal)
    {
        var sb = new StringBuilder();
        for (var i = 0; i < pascal.Length; i++)
        {
            var c = pascal[i];
            if (char.IsUpper(c) && i > 0) sb.Append('-');
            sb.Append(char.ToLowerInvariant(c));
        }
        return sb.ToString();
    }

    public static string Format<T>(T value) where T : struct, Enum => Maps(typeof(T)).Format[value];
    public static string Format(Type type, object value) => Maps(type).Format[value];

    public static T Parse<T>(string text) where T : struct, Enum => (T)Parse(typeof(T), text);

    public static object Parse(Type type, string text) =>
        Maps(type).Parse.TryGetValue(text, out var v) ? v : throw new FormatException($"'{text}' is not a valid {type.Name}.");
}
