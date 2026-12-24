namespace LifeMaintenance.Core.Entities;

// Enum names are PascalCase in C#; on the wire and in the database they are written
// in kebab-case ("half-yearly", "credit-card") to match the web app's types.ts.

public enum CurrencyCode { INR, USD, EUR, GBP, AED, SGD, AUD, CAD, JPY }
public enum MemberRole { Owner, Member }
public enum ContributionModel { Assigned, Equal, Percentage, Fixed }
public enum Frequency { OneTime, Weekly, Monthly, Quarterly, HalfYearly, Yearly, Custom }
public enum BillCategory { Housing, Utilities, Mobile, Internet, Loan, CreditCard, Insurance, Education, Other }
public enum PaymentMethod { Upi, BankTransfer, Card, Cash, AutoDebit, Other }
public enum Priority { Low, Normal, High }
public enum BillStatus { Active, Paused, Archived }
public enum AmountType { Fixed, Variable }
public enum BillingCycle { Monthly, Quarterly, HalfYearly, Yearly }
public enum SubscriptionStatus { Active, Paused, Cancelled }
public enum SubscriptionCategory { Entertainment, Music, Shopping, Cloud, Software, Fitness, News, Other }
public enum AutoRenew { Yes, No, Unknown }
public enum PaymentItemKind { Bill, Subscription }
public enum SettleKind { Expense, Settlement }
public enum VehicleType { Car, Bike }
public enum FuelType { Petrol, Diesel, Cng, Electric, Hybrid }
public enum MaintenanceType { Service, Oil, Tyres, Battery, Brakes, Filters, Repair, Other }
public enum VehicleDocumentType { Insurance, Puc, Registration, Licence, Warranty }
public enum SavingsGoalStatus { Active, Paused, Completed }
public enum SavingsGoalKind { Sip, Emergency, Vehicle, House, Vacation, Education, Gadget, Custom }
public enum SipFrequency { Daily, Weekly, Fortnightly, Monthly, Quarterly }
public enum SavingsTransactionType { Contribution, Withdrawal }
public enum SavingsEntrySource { Auto, TopUp }

/// <summary>Money coming in besides each person's salary (salaries are set on the profile).</summary>
public enum IncomeKind { Bonus, Business, Freelance, Rental, Interest, Dividend, Refund, Gift, Other }
public enum ReminderResolutionKind { Completed, Dismissed }
public enum DashboardScope { Mine, All }
public enum EmailDigest { Off, Daily, Weekly }
public enum MemberStatus { Active }
public enum Direction { Debit, Credit }
public enum UpiCategory { Food, Groceries, Pharmacy, Fuel, Shopping, Bills, Healthcare, Entertainment, Household, Personal, Sip, Transfers, Uncategorized }
public enum CategorySource { Manual, UserMapping, DefaultRule, Unresolved }
public enum ReviewStatus { NeedsReview, Confirmed, Excluded }
public enum UpiSourceType { Csv, Pdf, Manual }
public enum ProfileRole { Admin, Member }
public enum DocumentKind { Passport, IdCard, HealthInsurance, LifeInsurance, HomeInsurance, Warranty, Lease, Certificate, Other }
