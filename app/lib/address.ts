/** An address is kept as three parts (street, kelurahan, kecamatan) and shown or exported as one line. */
export interface Address {
  alamat: string;
  kelurahan: string;
  kecamatan: string;
}

export const EMPTY_ADDRESS: Address = { alamat: "", kelurahan: "", kecamatan: "" };

export function joinAddress(a: Partial<Address> | null | undefined): string {
  if (!a) return "";
  return [a.alamat, a.kelurahan, a.kecamatan]
    .map((p) => (p ?? "").trim())
    .filter(Boolean)
    .join(", ");
}

/** "Jl. Mawar 1, Sayang, Cianjur" -> street, kelurahan, kecamatan (the last two parts; the rest is the street). */
export function splitAddress(text: string): Address {
  const parts = text
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { ...EMPTY_ADDRESS };
  if (parts.length === 1) return { alamat: parts[0], kelurahan: "", kecamatan: "" };
  if (parts.length === 2) return { alamat: parts[0], kelurahan: parts[1], kecamatan: "" };
  return {
    alamat: parts.slice(0, -2).join(", "),
    kelurahan: parts[parts.length - 2],
    kecamatan: parts[parts.length - 1],
  };
}

export function sameAddress(a: Address, b: Address): boolean {
  return a.alamat === b.alamat && a.kelurahan === b.kelurahan && a.kecamatan === b.kecamatan;
}
