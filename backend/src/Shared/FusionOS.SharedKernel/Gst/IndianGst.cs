using System.Text.RegularExpressions;

namespace FusionOS.SharedKernel.Gst;

/// <summary>
/// Indian GST identifiers shared by every module (customers, suppliers,
/// company, products): GSTIN format + check digit, GST state codes and HSN/SAC
/// code shape. Pure functions, no I/O — a GSTIN that passes here is
/// well-formed, not necessarily active on the GST portal.
/// </summary>
public static partial class IndianGst
{
    /// <summary>GST state / UT codes (first two digits of a GSTIN and the "place of supply").</summary>
    public static readonly IReadOnlyDictionary<string, string> States = new Dictionary<string, string>
    {
        ["01"] = "Jammu and Kashmir", ["02"] = "Himachal Pradesh", ["03"] = "Punjab", ["04"] = "Chandigarh",
        ["05"] = "Uttarakhand", ["06"] = "Haryana", ["07"] = "Delhi", ["08"] = "Rajasthan", ["09"] = "Uttar Pradesh",
        ["10"] = "Bihar", ["11"] = "Sikkim", ["12"] = "Arunachal Pradesh", ["13"] = "Nagaland", ["14"] = "Manipur",
        ["15"] = "Mizoram", ["16"] = "Tripura", ["17"] = "Meghalaya", ["18"] = "Assam", ["19"] = "West Bengal",
        ["20"] = "Jharkhand", ["21"] = "Odisha", ["22"] = "Chhattisgarh", ["23"] = "Madhya Pradesh", ["24"] = "Gujarat",
        ["26"] = "Dadra and Nagar Haveli and Daman and Diu", ["27"] = "Maharashtra", ["29"] = "Karnataka", ["30"] = "Goa",
        ["31"] = "Lakshadweep", ["32"] = "Kerala", ["33"] = "Tamil Nadu", ["34"] = "Puducherry",
        ["35"] = "Andaman and Nicobar Islands", ["36"] = "Telangana", ["37"] = "Andhra Pradesh", ["38"] = "Ladakh",
        ["97"] = "Other Territory", ["99"] = "Centre Jurisdiction",
    };

    private const string Charset = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

    [GeneratedRegex("^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{1}Z[0-9A-Z]{1}$")]
    private static partial Regex GstinShape();

    [GeneratedRegex("^([0-9]{4}|[0-9]{6}|[0-9]{8})$")]
    private static partial Regex HsnShape();

    public static string Normalize(string? value) => (value ?? string.Empty).Trim().ToUpperInvariant().Replace(" ", string.Empty);

    /// <summary>Null when valid, otherwise a user-facing reason.</summary>
    public static string? ValidateGstin(string? gstin)
    {
        var g = Normalize(gstin);
        if (g.Length != 15) return "GSTIN must be 15 characters.";
        if (!GstinShape().IsMatch(g)) return "GSTIN format is invalid (expected e.g. 07AABCS1234F1Z5).";
        if (!States.ContainsKey(g[..2])) return $"GSTIN state code '{g[..2]}' is not a valid GST state code.";
        if (CheckDigit(g[..14]) != g[14]) return "GSTIN check digit does not match — please re-check the number.";
        return null;
    }

    public static bool IsValidGstin(string? gstin) => ValidateGstin(gstin) is null;

    /// <summary>GSTN's mod-36 check digit over the first 14 characters.</summary>
    public static char CheckDigit(string first14)
    {
        var sum = 0;
        for (var i = 0; i < 14; i++)
        {
            var value = Charset.IndexOf(first14[i]);
            if (value < 0) return '?';
            var product = value * (i % 2 == 0 ? 1 : 2);
            sum += product / 36 + product % 36;
        }
        return Charset[(36 - sum % 36) % 36];
    }

    public static string? StateCodeOf(string? gstin)
    {
        var g = Normalize(gstin);
        return g.Length >= 2 && States.ContainsKey(g[..2]) ? g[..2] : null;
    }

    public static bool IsValidStateCode(string? code) => code is not null && States.ContainsKey(code.Trim());

    /// <summary>HSN (goods) / SAC (services): 4, 6 or 8 digits.</summary>
    public static bool IsValidHsn(string? hsn) => HsnShape().IsMatch((hsn ?? string.Empty).Trim());
}
