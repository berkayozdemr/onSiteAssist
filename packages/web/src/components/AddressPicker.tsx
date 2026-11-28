import { addressCityLine, addressStreetLine, formatAddress, type AddressSuggestion, type VisitAddress } from "@onsite/shared";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { searchAddress } from "../api";
import { Icon, Spinner } from "./Icon";

/** Typing pauses this long before the search is asked, so a fast typist asks once and not per letter. */
const DEBOUNCE_MS = 300;
const MIN_QUERY = 3;
const INPUT = "block w-full rounded-xl border border-zinc-300 px-3 py-2.5 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25";

const COUNTRY: Record<VisitAddress["countryCode"], string> = { DE: "Germany", AT: "Austria", CH: "Switzerland" };

/**
 * The address field of a new visit. The installer types, picks one of the matching addresses in Germany,
 * Austria or Switzerland, and the visit gets the address with its position. The field is optional: with the
 * search down or nothing picked, the visit is created without an address and works as before.
 */
export function AddressPicker({
  value,
  onChange,
  onTextChange,
}: {
  value: VisitAddress | null;
  onChange: (address: VisitAddress | null) => void;
  /** What is typed and not picked. The form keeps it as the visit's name, so it is not lost when nothing is picked. */
  onTextChange?: (text: string) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<AddressSuggestion[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  /** True when the picked address came without a house number, so the field for it stays while it is typed. */
  const [numberMissing, setNumberMissing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const text = query.trim();
    if (value || text.length < MIN_QUERY) {
      setSuggestions(null);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchAddress(text, controller.signal)
        .then((reply) => {
          setSuggestions(reply.suggestions);
          setActive(0);
          setFailed(null);
          setSearching(false);
        })
        .catch((cause: unknown) => {
          if (controller.signal.aborted) return;
          setSuggestions(null);
          setFailed(cause instanceof Error ? cause.message : "The address search is not available.");
          setSearching(false);
        });
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, value]);

  const pick = ({ district: _district, ...address }: AddressSuggestion) => {
    setNumberMissing(address.houseNumber === null);
    onChange(address);
    setSuggestions(null);
  };

  const clear = () => {
    onChange(null);
    setNumberMissing(false);
    // Back to what was typed, so one wrong pick does not mean typing the street again.
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!suggestions?.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (index + (event.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length);
    } else if (event.key === "Enter") {
      // Enter picks the address. It must not send the form with half an address.
      event.preventDefault();
      pick(suggestions[active]!);
    } else if (event.key === "Escape") {
      setSuggestions(null);
    }
  };

  const labelText = (
    <>
      Address of the house <span className="font-normal text-zinc-500">(optional, Germany, Austria or Switzerland)</span>
    </>
  );

  if (value) {
    return (
      <div>
        <p className="mt-3 text-sm font-semibold text-ink">{labelText}</p>
        <div className="mt-1.5 flex items-start gap-2.5 rounded-xl border border-zinc-300 bg-zinc-50 px-3 py-2.5">
          <Icon name="pin" className="mt-1 size-4 shrink-0 text-zinc-500" />
          <p className="min-w-0 flex-1 text-base text-ink">
            <span className="block font-medium">{addressStreetLine(value)}</span>
            <span className="block text-zinc-600">
              {addressCityLine(value)}
              {value.countryCode !== "DE" && `, ${COUNTRY[value.countryCode]}`}
            </span>
          </p>
          <button type="button" onClick={clear} className="shrink-0 rounded-full px-2.5 py-1 text-sm font-semibold text-ink underline underline-offset-2 hover:bg-zinc-100">
            Change
          </button>
        </div>
        {numberMissing && (
          <label className="mt-2 flex items-center gap-2 text-sm text-zinc-600">
            <span>House number</span>
            <input
              value={value.houseNumber ?? ""}
              onChange={(event) => onChange({ ...value, houseNumber: event.target.value.trim() || null })}
              maxLength={20}
              inputMode="text"
              placeholder="4a"
              aria-label="House number"
              className="w-24 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-base text-ink outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
            />
            <span className="min-w-0">The map only knows the street. Type the number so it is on the visit.</span>
          </label>
        )}
      </div>
    );
  }

  const open = suggestions !== null && query.trim().length >= MIN_QUERY;
  return (
    <div>
      <label htmlFor={id} className="mt-3 block text-sm font-semibold text-ink">
        {labelText}
      </label>
      <div className="relative mt-1.5">
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && suggestions.length ? `${id}-option-${active}` : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            onTextChange?.(event.target.value);
          }}
          onKeyDown={onKeyDown}
          maxLength={120}
          placeholder="Street and number, then the town: Lindenweg 4 Buchholz"
          className={`${INPUT} pr-10`}
        />
        {searching && (
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-zinc-400">
            <Spinner />
          </span>
        )}
      </div>
      {open && suggestions.length > 0 && (
        <ul id={`${id}-list`} role="listbox" aria-label="Matching addresses" className="mt-1.5 divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-300 bg-white shadow-sm">
          {suggestions.map((suggestion, index) => (
            <li key={`${formatAddress(suggestion)}|${suggestion.latitude}`} id={`${id}-option-${index}`} role="option" aria-selected={index === active}>
              <button
                type="button"
                onClick={() => pick(suggestion)}
                onMouseEnter={() => setActive(index)}
                className={`flex min-h-12 w-full items-start gap-2.5 px-3 py-2.5 text-left ${index === active ? "bg-zinc-100" : "bg-white"}`}
              >
                <Icon name="pin" className="mt-1 size-4 shrink-0 text-zinc-400" />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-ink">
                    {addressStreetLine(suggestion)}
                    {suggestion.houseNumber === null && <span className="font-normal text-zinc-500"> (street, no house number)</span>}
                  </span>
                  <span className="block truncate text-sm text-zinc-600">
                    {addressCityLine(suggestion)}
                    {suggestion.district && ` (${suggestion.district})`}
                    {suggestion.countryCode !== "DE" && `, ${COUNTRY[suggestion.countryCode]}`}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && suggestions.length === 0 && !searching && <p className="mt-1.5 text-sm text-zinc-600">No address found. Check the spelling, or add the town or the postal code. The visit can also be created without an address.</p>}
      {failed && !open && query.trim().length >= MIN_QUERY && !searching && <p className="mt-1.5 text-sm text-amber-800">{failed} The visit can be created without an address.</p>}
      {!open && !failed && query.trim().length >= MIN_QUERY && !searching && <p className="mt-1.5 text-sm text-zinc-600">Pick an address from the list to add it to the visit.</p>}
    </div>
  );
}
