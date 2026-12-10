import { fieldsOutside, LIMITS, record } from "./envelope.js";

function extent(value) {
  return Number.isInteger(value) && value > 0 && value <= LIMITS.side;
}

function inspectPalette(palette) {
  if (!Array.isArray(palette) || !palette.length || palette.length > LIMITS.colors) {
    return false;
  }
  return palette.every(color => typeof color === "string" && /^#[0-9a-f]{6}$/iu.test(color));
}

function inspectRow(row, width, frequencies) {
  if (!Array.isArray(row) || !row.length || row.length > width) {
    return "image-row";
  }
  let column = 0;
  for (const run of row) {
    if (!Array.isArray(run) || run.length !== 2) {
      return "image-run";
    }
    const [color, length] = run;
    if (!Number.isInteger(color) || color < 0 || color >= frequencies.length) {
      return "image-color";
    }
    if (!Number.isInteger(length) || length <= 0 || column + length > width) {
      return "image-span";
    }
    column += length;
    frequencies[color] += length;
  }
  return column === width ? null : "image-width";
}

export function rasterInspection(value) {
  if (!record(value) || fieldsOutside(value, ["width", "height", "palette", "rows"]).length) {
    return { problem: "image-value" };
  }
  const { width, height, palette, rows } = value;
  if (!extent(width) || !extent(height)) {
    return { problem: "image-extent" };
  }
  if (!inspectPalette(palette)) {
    return { problem: "image-palette" };
  }
  if (!Array.isArray(rows) || rows.length !== height) {
    return { problem: "image-height" };
  }
  const bytes = width * height * 4;
  if (bytes > LIMITS.imageBytes) {
    return { problem: "image-limit" };
  }
  const frequencies = Array(palette.length).fill(0);
  let runs = 0;
  for (const [index, row] of rows.entries()) {
    const problem = inspectRow(row, width, frequencies);
    if (problem) {
      return { problem, row: index + 1 };
    }
    runs += row.length;
  }
  return {
    bytes,
    width,
    height,
    frequencies,
    runs,
    value
  };
}

function rgb(hex) {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16)
  ];
}

export function rasterPixels(inspection) {
  const { width, height, value } = inspection;
  const colors = value.palette.map(rgb);
  const pixels = new Uint8ClampedArray(width * height * 4);
  let offset = 0;
  for (const row of value.rows) {
    for (const [index, length] of row) {
      const [red, green, blue] = colors[index];
      for (let repeat = 0; repeat < length; repeat += 1) {
        pixels[offset++] = red;
        pixels[offset++] = green;
        pixels[offset++] = blue;
        pixels[offset++] = 255;
      }
    }
  }
  return pixels;
}

export function paletteUsage(inspection) {
  const total = inspection.width * inspection.height;
  return inspection.value.palette.map((color, index) => ({
    color,
    index,
    pixels: inspection.frequencies[index],
    percent: Math.round(100 * inspection.frequencies[index] / total)
  }));
}
