using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace FusionOS.Api.Host.Binding;

/// <summary>
/// JSON counterpart of <see cref="UtcDateTimeOffsetModelBinder"/>: request
/// bodies carrying a date-only value ("startDate": "2026-12-01") were read in
/// the server's local time zone and then rejected by Npgsql (non-UTC offset),
/// so creating e.g. a CRM campaign returned 500. Incoming values are now
/// normalised to UTC (date-only = midnight UTC); output is unchanged ISO 8601.
/// </summary>
public sealed class UtcDateTimeOffsetJsonConverter : JsonConverter<DateTimeOffset>
{
    public override DateTimeOffset Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        var text = reader.GetString();
        if (string.IsNullOrWhiteSpace(text)) throw new JsonException("A date is required.");
        if (!DateTimeOffset.TryParse(text.Trim(), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var value))
            throw new JsonException($"'{text}' is not a valid date.");
        return value.ToUniversalTime();
    }

    public override void Write(Utf8JsonWriter writer, DateTimeOffset value, JsonSerializerOptions options) =>
        writer.WriteStringValue(value); // same ISO 8601 output as the default serializer
}
