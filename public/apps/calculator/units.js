// Unit tables. Each factor is the size of one unit in the category's base unit.
export const CATEGORIES = {
  length: { label: 'Length', base: 'm', from: 'km', to: 'mi', units: { mm: ['Millimetres', 0.001], cm: ['Centimetres', 0.01], m: ['Metres', 1], km: ['Kilometres', 1000], in: ['Inches', 0.0254], ft: ['Feet', 0.3048], yd: ['Yards', 0.9144], mi: ['Miles', 1609.344], nmi: ['Nautical miles', 1852] } },
  mass: { label: 'Mass', from: 'kg', to: 'lb', units: { mg: ['Milligrams', 0.000001], g: ['Grams', 0.001], kg: ['Kilograms', 1], t: ['Tonnes', 1000], oz: ['Ounces', 0.028349523125], lb: ['Pounds', 0.45359237], st: ['Stone', 6.35029318] } },
  temperature: { label: 'Temperature', from: 'C', to: 'F', units: { C: ['Celsius (°C)', null], F: ['Fahrenheit (°F)', null], K: ['Kelvin (K)', null] } },
  volume: { label: 'Volume', from: 'L', to: 'galus', units: { mL: ['Millilitres', 0.001], L: ['Litres', 1], m3: ['Cubic metres', 1000], tsp: ['Teaspoons (US)', 0.00492892159375], tbsp: ['Tablespoons (US)', 0.01478676478125], floz: ['Fluid ounces (US)', 0.0295735295625], cup: ['Cups (US)', 0.2365882365], pt: ['Pints (US)', 0.473176473], qt: ['Quarts (US)', 0.946352946], galus: ['Gallons (US)', 3.785411784], galuk: ['Gallons (UK)', 4.54609] } },
  area: { label: 'Area', from: 'm2', to: 'ft2', units: { cm2: ['Square centimetres', 0.0001], m2: ['Square metres', 1], ha: ['Hectares', 10000], km2: ['Square kilometres', 1e6], in2: ['Square inches', 0.00064516], ft2: ['Square feet', 0.09290304], yd2: ['Square yards', 0.83612736], ac: ['Acres', 4046.8564224], mi2: ['Square miles', 2589988.110336] } },
  speed: { label: 'Speed', from: 'kmh', to: 'mph', units: { ms: ['Metres per second', 1], kmh: ['Kilometres per hour', 1 / 3.6], mph: ['Miles per hour', 0.44704], kn: ['Knots', 1852 / 3600], fts: ['Feet per second', 0.3048] } },
  data: { label: 'Data', from: 'GB', to: 'GiB', units: { bit: ['Bits', 1 / 8], B: ['Bytes', 1], kB: ['Kilobytes (1000)', 1e3], MB: ['Megabytes', 1e6], GB: ['Gigabytes', 1e9], TB: ['Terabytes', 1e12], KiB: ['Kibibytes (1024)', 1024], MiB: ['Mebibytes', 1024 ** 2], GiB: ['Gibibytes', 1024 ** 3], TiB: ['Tebibytes', 1024 ** 4], Mbit: ['Megabits', 125000], Gbit: ['Gigabits', 1.25e8] } },
  time: { label: 'Time', from: 'h', to: 'min', units: { ms: ['Milliseconds', 0.001], s: ['Seconds', 1], min: ['Minutes', 60], h: ['Hours', 3600], d: ['Days', 86400], wk: ['Weeks', 604800], mo: ['Months (average)', 2629746], yr: ['Years (average)', 31556952] } },
};

const toKelvin = { C: (v) => v + 273.15, F: (v) => ((v - 32) * 5) / 9 + 273.15, K: (v) => v };
const fromKelvin = { C: (k) => k - 273.15, F: (k) => ((k - 273.15) * 9) / 5 + 32, K: (k) => k };

export function convert(category, value, from, to) {
  if (category === 'temperature') {
    const out = fromKelvin[to](toKelvin[from](value));
    return Math.abs(out) < 1e-9 ? 0 : out;
  }
  const { units } = CATEGORIES[category];
  return (value * units[from][1]) / units[to][1];
}
