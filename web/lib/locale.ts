export function normalizeDigits(value: string): string {
  return value.replace(/[۰-۹٠-٩]/g, (char) =>
    String(
      "۰۱۲۳۴۵۶۷۸۹".includes(char)
        ? "۰۱۲۳۴۵۶۷۸۹".indexOf(char)
        : "٠١٢٣٤٥٦٧٨٩".indexOf(char),
    ),
  );
}
