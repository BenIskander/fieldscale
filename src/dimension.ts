type LengthUnit = "ft" | "m";

const fractions: Record<string, string> = {
  "½": "1/2",
  "¼": "1/4",
  "¾": "3/4",
  "⅛": "1/8",
  "⅜": "3/8",
  "⅝": "5/8",
  "⅞": "7/8",
  "⅓": "1/3",
  "⅔": "2/3",
};

function amount(input: string): number {
  const value = input.trim();
  if (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return Number(value);
  const match = /^(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(value);
  if (!match) throw Error("Enter a valid length.");
  const whole = Number(match[1] ?? 0),
    numerator = Number(match[2]),
    denominator = Number(match[3]);
  if (!(numerator > 0 && numerator < denominator)) throw Error("Enter a proper fraction.");
  return whole + numerator / denominator;
}

/** Parse a positive length into metres. Bare values use the supplied default unit. */
export function parseLength(text: string, defaultUnit: LengthUnit = "ft"): number {
  if (defaultUnit !== "ft" && defaultUnit !== "m") throw Error("Choose feet or metres.");
  let input = text.trim().toLowerCase().replace(/[′’]/g, "'").replace(/[″”]/g, '"');
  input = input.replace(
    /[½¼¾⅛⅜⅝⅞⅓⅔]/g,
    (fraction, offset: number) =>
      (offset > 0 && /\d/.test(input[offset - 1]) ? " " : "") + fractions[fraction],
  );
  let metres: number;
  if (/(?:ft|')\s+-\d/.test(input)) throw Error("Ambiguous negative inches.");
  const mixed = /^(.+?)\s*(?:ft|')\s*(?:-\s*)?(.+?)\s*(?:in|")$/.exec(input);
  if (mixed) {
    const feet = amount(mixed[1]),
      inches = amount(mixed[2]);
    if (inches >= 12) throw Error("Mixed inches must be less than 12.");
    metres = feet * 0.3048 + inches * 0.0254;
  } else {
    const single = /^(.*?)(mm|cm|ft|in|m|'|")$/.exec(input);
    const unit = single ? single[2] : defaultUnit;
    const value = amount(single ? single[1] : input);
    const factors: Record<string, number> = {
      mm: 0.001,
      cm: 0.01,
      m: 1,
      ft: 0.3048,
      "'": 0.3048,
      in: 0.0254,
      '"': 0.0254,
    };
    metres = value * factors[unit];
  }
  if (!Number.isFinite(metres) || metres <= 0) throw Error("Enter a positive finite length.");
  return metres;
}
