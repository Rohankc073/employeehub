import { BoxIcon, IdCardIcon, LaptopIcon, PhoneIcon, SimIcon } from "./assetIcons";

export const ASSET_TYPES = [
  { value: "laptop", label: "Laptop", plural: "Laptops", icon: LaptopIcon, color: "#1E4BD2" },
  { value: "phone", label: "Phone", plural: "Phones", icon: PhoneIcon, color: "#7C3AED" },
  { value: "sim", label: "SIM card", plural: "SIM cards", icon: SimIcon, color: "#0F8B8D" },
  { value: "id_card", label: "ID card", plural: "ID cards", icon: IdCardIcon, color: "#C2410C" },
  { value: "other", label: "Other", plural: "Other", icon: BoxIcon, color: "#616579" },
];

export const typeOf = (value) => ASSET_TYPES.find((t) => t.value === value) ?? ASSET_TYPES[4];

export const CONDITIONS = [
  { value: "new", label: "New" },
  { value: "good", label: "Good" },
  { value: "fair", label: "Fair" },
  { value: "damaged", label: "Damaged" },
];

export const ASSET_STATUS = {
  assigned: { label: "With employee", tone: "accent" },
  returned: { label: "Returned", tone: "neutral" },
  lost: { label: "Not returned", tone: "danger" },
};

/** Best identifying number for display: IMEI for phones, number for SIMs, and so on. */
export function identifierOf(a) {
  if (a.type === "phone" && a.imei) return { label: "IMEI", value: a.imei };
  if (a.type === "sim" && a.sim_number) return { label: "Number", value: a.sim_number };
  if (a.type === "id_card" && a.id_card_number) return { label: "Card no.", value: a.id_card_number };
  if (a.serial_number) return { label: "Serial", value: a.serial_number };
  return null;
}

export function assetName(a) {
  if (a.type === "sim" && a.sim_provider) return `${a.sim_provider} SIM`;
  return [a.brand, a.model].filter(Boolean).join(" ") || typeOf(a.type).label;
}

export const TAG_PREFIX = { laptop: "LAP", phone: "PHN", sim: "SIM", id_card: "IDC", other: "AST" };
