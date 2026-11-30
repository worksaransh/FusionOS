using System.Globalization;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace FusionOS.Api.Host.Binding;

/// <summary>
/// Binds DateTimeOffset query/route values as UTC. The default binder reads
/// a date-only value ("2026-11-30") in the server's local time zone, so on a
/// server running in IST it becomes 2026-11-30T00:00+05:30 — and Npgsql
/// refuses to write any non-UTC offset to a timestamptz column, which turned
/// every date-filtered report (trial balance, P&amp;L, GST summary …) into a
/// 500. Date-only values now mean midnight UTC; values with an explicit
/// offset keep their instant and are converted to UTC.
/// </summary>
public sealed class UtcDateTimeOffsetModelBinder : IModelBinder
{
    public Task BindModelAsync(ModelBindingContext bindingContext)
    {
        var value = bindingContext.ValueProvider.GetValue(bindingContext.ModelName);
        if (value == ValueProviderResult.None) return Task.CompletedTask;
        bindingContext.ModelState.SetModelValue(bindingContext.ModelName, value);

        var text = value.FirstValue;
        if (string.IsNullOrWhiteSpace(text))
        {
            if (Nullable.GetUnderlyingType(bindingContext.ModelType) is null)
                bindingContext.ModelState.TryAddModelError(bindingContext.ModelName, "A date is required.");
            return Task.CompletedTask;
        }

        if (DateTimeOffset.TryParse(text.Trim(), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var parsed))
        {
            bindingContext.Result = ModelBindingResult.Success(parsed.ToUniversalTime());
        }
        else
        {
            bindingContext.ModelState.TryAddModelError(bindingContext.ModelName, $"'{text}' is not a valid date.");
        }
        return Task.CompletedTask;
    }
}

public sealed class UtcDateTimeOffsetModelBinderProvider : IModelBinderProvider
{
    public IModelBinder? GetBinder(ModelBinderProviderContext context)
    {
        var type = context.Metadata.ModelType;
        var isDate = type == typeof(DateTimeOffset) || type == typeof(DateTimeOffset?);
        // Only simple values (query string / route); JSON bodies use System.Text.Json.
        return isDate && !context.Metadata.IsComplexType ? new UtcDateTimeOffsetModelBinder() : null;
    }
}
