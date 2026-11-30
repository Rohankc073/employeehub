// Country names for filling the "nationality" field in letters (mirrors the client list).
const NAMES = {
  IN: "Indian", NP: "Nepalese", PK: "Pakistani", BD: "Bangladeshi", LK: "Sri Lankan", PH: "Filipino",
  AE: "Emirati", EG: "Egyptian", JO: "Jordanian", LB: "Lebanese", SY: "Syrian", SD: "Sudanese",
  KE: "Kenyan", UG: "Ugandan", NG: "Nigerian", GH: "Ghanaian", ET: "Ethiopian", ID: "Indonesian",
  CN: "Chinese", GB: "British", US: "American",
};
const countryName = (code) => (code ? (NAMES[code] ?? null) : null);
module.exports = { countryName };
