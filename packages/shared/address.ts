/**
 * The address of a visit: picked from the address search when a visit is created, stored with its position,
 * and used for the roof lookup and the pre-visit prep.
 *
 *   GET /api/address/search?q=...   AddressSearchReply out
 *
 * Reonic works in Germany, Austria and Switzerland, so only those countries are offered, and addresses are
 * written the German way: street and house number, then postal code and town.
 */
import { z } from "zod";

export const ADDRESS_COUNTRIES = ["DE", "AT", "CH"] as const;
export const AddressCountrySchema = z.enum(ADDRESS_COUNTRIES);
export type AddressCountry = z.infer<typeof AddressCountrySchema>;

const COUNTRY_NAME: Record<AddressCountry, string> = { DE: "Deutschland", AT: "Österreich", CH: "Schweiz" };

export const VisitAddressSchema = z.object({
  street: z.string().trim().min(1).max(120),
  /** Null when only the street was picked. The position is then the middle of the street, not the house. */
  houseNumber: z.string().trim().min(1).max(20).nullable(),
  postalCode: z.string().trim().min(1).max(12).nullable(),
  city: z.string().trim().min(1).max(120),
  countryCode: AddressCountrySchema,
  /** The position of the house (or of the street when there is no house number). */
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
export type VisitAddress = z.infer<typeof VisitAddressSchema>;

/** One hit of the address search. `district` only tells two streets of the same name in one town apart. */
export const AddressSuggestionSchema = VisitAddressSchema.extend({ district: z.string().nullable() });
export type AddressSuggestion = z.infer<typeof AddressSuggestionSchema>;

export const AddressSearchReplySchema = z.object({ suggestions: z.array(AddressSuggestionSchema) });
export type AddressSearchReply = z.infer<typeof AddressSearchReplySchema>;

type AddressText = Pick<VisitAddress, "street" | "houseNumber" | "postalCode" | "city" | "countryCode">;

/** "Lindenweg 4" */
export const addressStreetLine = (address: AddressText): string => [address.street, address.houseNumber].filter(Boolean).join(" ");

/** "21244 Buchholz in der Nordheide" */
export const addressCityLine = (address: AddressText): string => [address.postalCode, address.city].filter(Boolean).join(" ");

/** "Lindenweg 4, 21244 Buchholz in der Nordheide". The country is added outside Germany. */
export function formatAddress(address: AddressText): string {
  const parts = [addressStreetLine(address), addressCityLine(address)];
  if (address.countryCode !== "DE") parts.push(COUNTRY_NAME[address.countryCode]);
  return parts.join(", ");
}
