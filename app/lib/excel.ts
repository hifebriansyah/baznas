import { splitAddress, joinAddress } from "~/lib/address";
import { emptyDraft, type MustahikDraft } from "~/lib/mustahik-form";
import type { MustahikItem } from "~/lib/types";

/** Columns of the penerima manfaat sheet, same as rev-1/REFERENSI TEMPLATE.xlsx; the export uses them too, so it can be uploaded again. */
export const PENERIMA_HEADERS = [
  "NIK",
  "NAMA",
  "JENIS KELAMIN",
  "TANGGAL LAHIR",
  "KONTAK (WHATSAPP)",
  "PEKERJAAN",
  "JENIS ASNAF",
  "ALAMAT KTP",
  "ALAMAT DOMISILI",
  "ALAMAT PEKERJAAN/USAHA",
] as const;

const HEADER_CELLS = PENERIMA_HEADERS.map((value) => ({ value, fontWeight: "bold" as const }));
const COLUMN_WIDTHS = [20, 28, 16, 16, 20, 22, 16, 48, 48, 48].map((width) => ({ width }));

async function save(rows: unknown[][], fileName: string) {
  const { default: writeExcelFile } = await import("write-excel-file/browser");
  await writeExcelFile(rows as never, { columns: COLUMN_WIDTHS } as never).toFile(fileName);
}

export async function downloadPenerimaTemplate() {
  await save([HEADER_CELLS], "template-penerima-manfaat.xlsx");
}

export async function exportPenerima(list: MustahikItem[], fileName: string) {
  const rows = list.map((m) => [
    m.nik,
    m.nama,
    m.jenis_kelamin,
    m.tanggal_lahir ?? "",
    m.kontak,
    m.pekerjaan,
    m.asnaf,
    joinAddress({ alamat: m.alamat, kelurahan: m.kelurahan, kecamatan: m.kecamatan }),
    joinAddress({ alamat: m.domisili_alamat ?? "", kelurahan: m.domisili_kelurahan ?? "", kecamatan: m.domisili_kecamatan ?? "" }),
    joinAddress({ alamat: m.usaha_alamat ?? "", kelurahan: m.usaha_kelurahan ?? "", kecamatan: m.usaha_kecamatan ?? "" }),
  ]);
  await save([HEADER_CELLS, ...rows], fileName);
}

const norm = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z]/g, "");

function text(cell: unknown): string {
  if (cell === null || cell === undefined) return "";
  if (cell instanceof Date) return isoDate(cell);
  return String(cell).trim();
}

function isoDate(d: Date): string {
  // spreadsheet dates are midnight UTC
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** 1995-01-31, 31/01/1995 and 31-01-1995 all become 1995-01-31; anything else is returned unchanged (and fails validation). */
function toIsoDate(cell: unknown): string {
  if (cell instanceof Date) return isoDate(cell);
  const t = text(cell);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return t;
}

/** A phone number typed as a number loses its leading zero in Excel (81234567801); put it back. */
function toKontak(cell: unknown): string {
  const t = text(cell).replace(/[\s-]/g, "");
  return /^8\d{7,}$/.test(t) ? `0${t}` : t;
}

function toGender(cell: unknown): "Laki-laki" | "Perempuan" {
  const t = text(cell).toLowerCase();
  return t.startsWith("p") || t.startsWith("w") ? "Perempuan" : "Laki-laki";
}

function toAsnaf(cell: unknown, known: string[]): string {
  const t = text(cell).toLowerCase();
  if (t === "riqab" && known.includes("Riqob")) return "Riqob";
  return known.find((a) => a.toLowerCase() === t) ?? text(cell);
}

export interface ImportResult {
  drafts: MustahikDraft[];
  /** Rows (1-based sheet row numbers) that were skipped, with the reason. */
  skipped: string[];
}

/** Reads a filled-in template. The header row is found by its column names, so extra or reordered columns are fine. */
export async function readPenerimaFile(file: File, asnaf: string[]): Promise<ImportResult> {
  const { readSheet } = await import("read-excel-file/browser");
  const rows = (await readSheet(file)) as unknown[][];
  const headerIndex = rows.findIndex((r) => r.some((c) => norm(c) === "NIK"));
  if (headerIndex < 0) throw new Error("Kolom NIK tidak ditemukan. Gunakan template yang diunduh dari halaman ini.");

  const columns = new Map<string, number>();
  rows[headerIndex].forEach((c, i) => columns.set(norm(c), i));
  const find = (...names: string[]) => {
    for (const n of names) {
      for (const [key, idx] of columns) if (key === n || key.startsWith(n)) return idx;
    }
    return -1;
  };
  const col = {
    nik: find("NIK"),
    nama: find("NAMA"),
    jk: find("JENISKELAMIN"),
    lahir: find("TANGGALLAHIR"),
    kontak: find("KONTAK"),
    kerja: find("PEKERJAAN"),
    asnaf: find("JENISASNAF"),
    ktp: find("ALAMATKTP"),
    domisili: find("ALAMATDOMISILI"),
    usaha: find("ALAMATPEKERJAAN"),
  };
  const get = (row: unknown[], i: number) => (i < 0 ? undefined : row[i]);

  const drafts: MustahikDraft[] = [];
  const skipped: string[] = [];
  rows.slice(headerIndex + 1).forEach((row, i) => {
    if (row.every((c) => text(c) === "")) return;
    const sheetRow = headerIndex + i + 2;
    const d = emptyDraft();
    d.nik = text(get(row, col.nik)).replace(/\D/g, "");
    d.nama = text(get(row, col.nama));
    d.jenis_kelamin = toGender(get(row, col.jk));
    d.tanggal_lahir = toIsoDate(get(row, col.lahir));
    d.kontak = toKontak(get(row, col.kontak));
    d.pekerjaan = text(get(row, col.kerja));
    d.asnaf = toAsnaf(get(row, col.asnaf), asnaf);
    d.ktp = splitAddress(text(get(row, col.ktp)));
    const domisili = text(get(row, col.domisili));
    d.sameDomisili = domisili === "";
    if (!d.sameDomisili) d.domisili = splitAddress(domisili);
    d.usaha = splitAddress(text(get(row, col.usaha)));
    if (!d.nik && !d.nama) {
      skipped.push(`Baris ${sheetRow}: NIK dan nama kosong`);
      return;
    }
    drafts.push(d);
  });
  return { drafts, skipped };
}
