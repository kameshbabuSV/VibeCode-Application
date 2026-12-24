using System.Globalization;
using System.Net;
using System.Text;
using LifeMaintenance.Core.Entities;

namespace LifeMaintenance.Api.Reminders;

/// <summary>A phone notification: what the lock screen shows and where a tap goes.</summary>
public record PushMessage(string Title, string Body, string Url, string Tag);

/// <summary>An email: subject, HTML and plain-text versions.</summary>
public record EmailMessage(string Subject, string Html, string Text);

/// <summary>
/// The words of reminders. Everyone in the household hears about shared items; the person responsible
/// is told it's theirs, everyone else who is handling it.
/// </summary>
/// <param name="profileId">The reader, for emails ("you"); null for phone notifications, which go to the whole household.</param>
public class ReminderText(HouseholdData data, string? profileId, string appUrl)
{
    readonly Dictionary<string, string> _names = data.Profiles.ToDictionary(p => p.Id, p => FirstName(p.Name));
    readonly CurrencyCode _currency = data.Settings.Currency;

    static string FirstName(string name) => name.Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "Someone";
    string Name(string? id) => id is not null && _names.TryGetValue(id, out var n) ? n : "someone";

    public static string When(int days) => days switch
    {
        0 => "today",
        1 => "tomorrow",
        > 1 => $"in {days} days",
        -1 => "1 day ago",
        _ => $"{-days} days ago",
    };

    /// <summary>"Electricity ₹2,140 due tomorrow" / "Electricity ₹2,140 overdue · 4 days".</summary>
    public string Line(Firing f, bool amounts)
    {
        var t = f.Thing;
        var amount = amounts && t.Amount is { } a && a > 0 ? $" {Money(a)}" : "";
        if (f.Days < 0) return $"{t.Name}{amount} overdue · {-f.Days} {(f.Days == -1 ? "day" : "days")}";
        return t.Verb == "is today" ? $"{t.Name} today" : $"{t.Name}{amount} {t.Verb} {When(f.Days)}";
    }

    /// <summary>Who handles it, from this person's point of view.</summary>
    public string Whose(DueThing t) =>
        string.IsNullOrEmpty(t.ResponsibleUserId) ? "No one is assigned yet."
        : t.ResponsibleUserId == profileId ? "You're responsible for this."
        : $"{Name(t.ResponsibleUserId)} is handling this.";

    string ShortWhose(DueThing t) =>
        string.IsNullOrEmpty(t.ResponsibleUserId) ? "unassigned" : t.ResponsibleUserId == profileId ? "you" : Name(t.ResponsibleUserId);

    public string Nudge(OpenBalance b, bool amounts)
    {
        var amount = amounts ? $" {Money(b.Amount)}" : "";
        if (b.From == profileId) return $"You owe {Name(b.To)}{amount}";
        if (b.To == profileId) return $"{Name(b.From)} owes you{amount}";
        return $"{Name(b.From)} owes {Name(b.To)}{amount}";
    }

    /// <summary>One notification for the day: the single item in full, or a short list.</summary>
    /// <param name="slot">Set for a bill's own notification time, so it doesn't replace the day's main notification.</param>
    public PushMessage? Push(List<Firing> firing, List<OpenBalance> nudges, bool amounts, DateOnly today, TimeOnly? slot = null)
    {
        var count = firing.Count + nudges.Count;
        if (count == 0) return null;
        var tag = slot is { } t ? $"reminders-{today:yyyy-MM-dd}-{t:HHmm}" : $"reminders-{today:yyyy-MM-dd}";
        if (firing.Count == 1 && nudges.Count == 0)
        {
            var f = firing[0];
            return new(Line(f, amounts), Whose(f.Thing), f.Thing.Href, tag);
        }
        if (firing.Count == 0 && nudges.Count == 1)
            return new($"{Nudge(nudges[0], amounts)} · time to settle up", $"Open for {nudges[0].Days} days.", "/settle-up", tag);

        var lines = firing.Select(f => $"{Line(f, amounts)} · {ShortWhose(f.Thing)}")
            .Concat(nudges.Select(n => $"{Nudge(n, amounts)} · settle up")).ToList();
        var body = string.Join("\n", lines.Take(4)) + (lines.Count > 4 ? $"\n+{lines.Count - 4} more" : "");
        var overdue = firing.Count(f => f.Days < 0);
        var title = overdue > 0 ? $"{count} reminders · {overdue} overdue" : $"{count} reminders for today";
        return new(title, body, "/reminders", tag);
    }

    /// <summary>The email summary: overdue, due soon, and Settle up. Null when there's nothing to say.</summary>
    public EmailMessage? Digest(string personName, List<Firing> upcoming, List<OpenBalance> balances, bool weekly)
    {
        if (upcoming.Count == 0 && balances.Count == 0) return null;
        var overdue = upcoming.Where(f => f.Days < 0).ToList();
        var soon = upcoming.Where(f => f.Days >= 0).ToList();
        var subject = overdue.Count > 0
            ? $"{overdue.Count} overdue, {soon.Count} due this week · KleanAspect"
            : $"{soon.Count} due this week · KleanAspect";

        var html = new StringBuilder();
        var text = new StringBuilder();
        html.Append("<div style=\"font-family:Segoe UI,Arial,sans-serif;max-width:560px;color:#0f2238\">");
        html.Append($"<p style=\"font-size:16px\">Hi {Esc(personName)},</p>");
        html.Append($"<p style=\"color:#4a5b70\">Here's your {(weekly ? "week" : "day")} at a glance.</p>");
        text.AppendLine($"Hi {personName},").AppendLine().AppendLine($"Here's your {(weekly ? "week" : "day")} at a glance.").AppendLine();

        void Section(string title, string colour, IEnumerable<(string Line, string Whose, string Href)> rows)
        {
            var list = rows.ToList();
            if (list.Count == 0) return;
            html.Append($"<h3 style=\"font-size:14px;margin:20px 0 6px;color:{colour}\">{Esc(title)}</h3><table style=\"width:100%;border-collapse:collapse\">");
            text.AppendLine(title.ToUpperInvariant());
            foreach (var (line, whose, href) in list)
            {
                html.Append($"<tr><td style=\"padding:8px 0;border-top:1px solid #e5eaf1\"><a href=\"{Esc(Link(href))}\" style=\"color:#0f2238;text-decoration:none;font-weight:600\">{Esc(line)}</a>"
                    + $"<div style=\"font-size:12px;color:#6b7a8c\">{Esc(whose)}</div></td></tr>");
                text.AppendLine($"- {line} ({whose})");
            }
            html.Append("</table>");
            text.AppendLine();
        }

        Section("Overdue", "#b42318", overdue.Select(f => (Line(f, true), Whose(f.Thing), f.Thing.Href)));
        Section(weekly ? "Due this week" : "Coming up", "#1b3d8f", soon.Select(f => (Line(f, true), Whose(f.Thing), f.Thing.Href)));
        Section("Settle up", "#b54708", balances.Select(b => (Nudge(b, true), $"Open for {b.Days} days", "/settle-up")));

        html.Append($"<p style=\"margin-top:24px\"><a href=\"{Esc(Link("/"))}\" style=\"background:#2563eb;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none\">Open KleanAspect</a></p>");
        html.Append($"<p style=\"font-size:12px;color:#8696a8;margin-top:24px\">You get this {(weekly ? "every Monday" : "every day")} because of your reminder settings. Change or turn it off in Settings → Your reminders.</p></div>");
        text.AppendLine($"Open KleanAspect: {Link("/")}").AppendLine().AppendLine("Change or turn off these emails in Settings → Your reminders.");
        return new(subject, html.ToString(), text.ToString());
    }

    string Link(string href) => appUrl.TrimEnd('/') + href;
    static string Esc(string s) => WebUtility.HtmlEncode(s);

    public string Money(decimal amount)
    {
        var (symbol, culture) = _currency switch
        {
            CurrencyCode.INR => ("₹", "en-IN"),
            CurrencyCode.USD => ("$", "en-US"),
            CurrencyCode.EUR => ("€", "en-IE"),
            CurrencyCode.GBP => ("£", "en-GB"),
            CurrencyCode.JPY => ("¥", "ja-JP"),
            CurrencyCode.AUD => ("A$", "en-AU"),
            CurrencyCode.CAD => ("C$", "en-CA"),
            CurrencyCode.SGD => ("S$", "en-SG"),
            _ => ($"{_currency} ", "en-US"),
        };
        var digits = amount == Math.Floor(amount) ? "N0" : "N2";
        return symbol + amount.ToString(digits, CultureInfo.GetCultureInfo(culture));
    }
}
