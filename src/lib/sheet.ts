// Small helpers for reading Excel files with SheetJS.
// SheetJS is only needed here, so it loads the first time you use import or export.
type XLSXLib = typeof import("xlsx");
let xlsxP: Promise<XLSXLib> | undefined;
export const ensureXLSX = (): Promise<XLSXLib> =>
	xlsxP ||
	(xlsxP = import("xlsx").then(
		(m) => (m as unknown as { default?: XLSXLib }).default || m,
	));

// Rows as arrays, always counting columns from A even when a sheet's used range starts further right.
export type Cell = string | number | boolean | null;
export const sheetRows = (
	X: XLSXLib,
	ws: import("xlsx").WorkSheet,
): Cell[][] => {
	const rg = X.utils.decode_range(ws["!ref"] || "A1");
	return X.utils.sheet_to_json<Cell[]>(ws, {
		header: 1,
		raw: true,
		defval: null,
		blankrows: true,
		range: { s: { r: 0, c: 0 }, e: rg.e },
	});
};
export const serialDate = (s: number): string =>
	new Date(Math.round((s - 25569) * 864e5)).toISOString().slice(0, 10);
export const isNum = (v: unknown): v is number =>
	typeof v === "number" && Number.isFinite(v);
