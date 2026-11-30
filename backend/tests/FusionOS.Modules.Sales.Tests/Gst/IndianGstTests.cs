using FluentAssertions;
using FusionOS.Modules.Sales.Domain.Customers;
using FusionOS.SharedKernel.Gst;
using Xunit;

namespace FusionOS.Modules.Sales.Tests.Gst;

public class IndianGstTests
{
    [Theory]
    [InlineData("27AAPFU0939F1ZV")] // widely published sample GSTIN (Maharashtra)
    [InlineData(" 27aapfu0939f1zv ")]
    public void ValidGstin_Passes(string gstin) => IndianGst.ValidateGstin(gstin).Should().BeNull();

    [Theory]
    [InlineData("27AAPFU0939F1ZX", "check digit")]
    [InlineData("27AAPFU0939F1Z", "15 characters")]
    [InlineData("98AAPFU0939F1ZV", "state code")]
    [InlineData("27AAPFU0939F1AV", "format")]
    public void InvalidGstin_ExplainsWhy(string gstin, string reason) =>
        IndianGst.ValidateGstin(gstin).Should().Contain(reason);

    [Fact]
    public void CheckDigit_MatchesPublishedSample() => IndianGst.CheckDigit("27AAPFU0939F1Z").Should().Be('V');

    [Theory]
    [InlineData("4820", true)]
    [InlineData("482010", true)]
    [InlineData("48201000", true)]
    [InlineData("48201", false)]
    [InlineData("ABCD", false)]
    public void Hsn(string code, bool ok) => IndianGst.IsValidHsn(code).Should().Be(ok);

    [Fact]
    public void Customer_GstinSetsState_AndUnregisteredKeepsStateOnly()
    {
        var c = Customer.Create(Guid.NewGuid(), "Metro", "C1");
        c.SetGstRegistration("27aapfu0939f1zv", "07");
        c.Gstin.Should().Be("27AAPFU0939F1ZV");
        c.StateCode.Should().Be("27");

        c.SetGstRegistration(null, "7");
        c.Gstin.Should().BeNull();
        c.StateCode.Should().Be("07");

        var act = () => c.SetGstRegistration("27AAPFU0939F1ZX", null);
        act.Should().Throw<ArgumentException>().WithMessage("*check digit*");
    }
}
