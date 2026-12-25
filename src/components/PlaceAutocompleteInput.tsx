import { Loader2, LocateFixed, MapPin, Search, X } from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { STOPS } from '../domain/catalog';
import {
  buildDynamicPlace,
  isWithinKarachiBounds,
  resolveExactPlace,
  searchPlaces,
  type ResolvedPlace,
} from '../domain/placeResolver';
import type { LanguageMode } from '../domain/types';
import { searchKarachiPlaces } from '../services/geocoder';

export interface PlaceAutocompleteInputProps {
  id: string;
  label: string;
  placeholder?: string;
  selectedPlace: ResolvedPlace | null;
  languageMode: LanguageMode;
  onSelectPlace: (place: ResolvedPlace) => void;
  searchPlacesOnline?: (query: string) => Promise<ResolvedPlace[]>;
  showGpsButton?: boolean;
}

const MAX_LOCAL_SUGGESTIONS = 8;

export function PlaceAutocompleteInput({
  id,
  label,
  placeholder = 'Stop or any Karachi area (EN / Urdu)',
  selectedPlace,
  languageMode,
  onSelectPlace,
  searchPlacesOnline = searchKarachiPlaces,
  showGpsButton = false,
}: PlaceAutocompleteInputProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [draftText, setDraftText] = useState<string>(selectedPlace?.name ?? '');
  const [isFocused, setIsFocused] = useState<boolean>(false);
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [hasTypedSinceFocus, setHasTypedSinceFocus] = useState<boolean>(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [onlineResults, setOnlineResults] = useState<ResolvedPlace[]>([]);
  const [isSearchingOnline, setIsSearchingOnline] = useState<boolean>(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState<boolean>(false);

  // Sync input text from external updates (Scenario chips, Swap, Gemini Voice Dock)
  // ONLY when the user is not actively typing in the field.
  useEffect(() => {
    if (!isFocused && selectedPlace) {
      setDraftText(selectedPlace.name);
    }
  }, [isFocused, selectedPlace]);

  // Close dropdown on outside pointer interaction
  useEffect(() => {
    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setIsFocused(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, []);

  const trimmedQuery = draftText.trim();
  const isShowingSelectedVerbatim =
    selectedPlace !== null &&
    trimmedQuery.toLowerCase() === selectedPlace.name.trim().toLowerCase();
  const showCuratedList =
    !trimmedQuery || (isShowingSelectedVerbatim && !hasTypedSinceFocus);

  const localSuggestions = useMemo(() => {
    // When empty or matching the currently selected place verbatim on first focus,
    // show curated stops/areas so clicking the field lets users pick a different place immediately.
    if (showCuratedList) {
      return searchPlaces('').slice(0, MAX_LOCAL_SUGGESTIONS);
    }
    return searchPlaces(trimmedQuery).slice(0, MAX_LOCAL_SUGGESTIONS);
  }, [showCuratedList, trimmedQuery]);

  // Debounced live Karachi geocoding for non-exact typed queries
  useEffect(() => {
    if (!isOpen || trimmedQuery.length < 3 || (isShowingSelectedVerbatim && !hasTypedSinceFocus)) {
      setOnlineResults([]);
      setIsSearchingOnline(false);
      return;
    }
    if (resolveExactPlace(trimmedQuery)) {
      setOnlineResults([]);
      setIsSearchingOnline(false);
      return;
    }

    let cancelled = false;
    setIsSearchingOnline(true);
    const timer = setTimeout(() => {
      searchPlacesOnline(trimmedQuery)
        .then((hits) => {
          if (!cancelled) {
            setOnlineResults(hits);
            setIsSearchingOnline(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setOnlineResults([]);
            setIsSearchingOnline(false);
          }
        });
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hasTypedSinceFocus, isOpen, isShowingSelectedVerbatim, searchPlacesOnline, trimmedQuery]);

  const mergedSuggestions = useMemo(() => {
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const out: ResolvedPlace[] = [];

    for (const item of [...localSuggestions, ...onlineResults]) {
      const normName = item.name.trim().toLowerCase();
      if (seenIds.has(item.id) || seenNames.has(normName)) continue;
      seenIds.add(item.id);
      seenNames.add(normName);
      out.push(item);
    }
    return out;
  }, [localSuggestions, onlineResults]);

  const commitSelection = (place: ResolvedPlace) => {
    onSelectPlace(place);
    setDraftText(place.name);
    setHasTypedSinceFocus(false);
    setIsOpen(false);
    setActiveIndex(-1);
    setOnlineResults([]);
    setIsSearchingOnline(false);
    setGpsStatus(null);
  };

  const handleClear = () => {
    setDraftText('');
    setHasTypedSinceFocus(true);
    setOnlineResults([]);
    setActiveIndex(-1);
    setIsOpen(true);
    setGpsStatus(null);
    inputRef.current?.focus();
  };

  const handleUseMyLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('Location unavailable in this browser.');
      return;
    }
    setIsLocating(true);
    setGpsStatus(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (!isWithinKarachiBounds({ lat, lng })) {
          setGpsStatus('GPS is outside Karachi bounds — pick a Karachi stop.');
          return;
        }
        const dynamicHere = buildDynamicPlace({
          name: 'My Location',
          urduName: 'میرا مقام',
          lat,
          lng,
          id: `dyn-gps-${lat.toFixed(4)}-${lng.toFixed(4)}`,
        });
        if (dynamicHere) {
          commitSelection(dynamicHere);
        }
      },
      () => {
        setIsLocating(false);
        setGpsStatus('Location permission denied — type a Karachi area instead.');
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 10000 }
    );
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) setIsOpen(true);
      setActiveIndex((prev) =>
        mergedSuggestions.length === 0
          ? -1
          : (prev + 1) % mergedSuggestions.length
      );
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) setIsOpen(true);
      setActiveIndex((prev) =>
        mergedSuggestions.length === 0
          ? -1
          : prev <= 0
            ? mergedSuggestions.length - 1
            : prev - 1
      );
      return;
    }
    if (e.key === 'Enter') {
      if (isOpen && mergedSuggestions.length > 0) {
        e.preventDefault();
        const chosen =
          activeIndex >= 0 && activeIndex < mergedSuggestions.length
            ? mergedSuggestions[activeIndex]
            : mergedSuggestions[0];
        commitSelection(chosen);
      } else if (trimmedQuery.length >= 3) {
        e.preventDefault();
        setIsSearchingOnline(true);
        searchPlacesOnline(trimmedQuery)
          .then((hits) => {
            setIsSearchingOnline(false);
            if (hits[0]) {
              commitSelection(hits[0]);
            } else {
              setOnlineResults([]);
            }
          })
          .catch(() => {
            setIsSearchingOnline(false);
          });
      }
    }
  };

  const listboxId = `${id}-listbox`;

  return (
    <div ref={containerRef} className="relative flex flex-1 flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="text-xs font-semibold uppercase tracking-wider"
          style={{ color: 'var(--text-secondary)' }}
        >
          {label}
        </label>
        {showGpsButton ? (
          <button
            type="button"
            onClick={handleUseMyLocation}
            disabled={isLocating}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.6875rem] font-semibold transition hover:brightness-110"
            style={{ color: 'var(--fleet-green-line)' }}
          >
            {isLocating ? (
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            ) : (
              <LocateFixed className="size-3" aria-hidden="true" />
            )}
            Use My GPS
          </button>
        ) : null}
      </div>

      <div className="relative flex items-center">
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          aria-controls={listboxId}
          aria-activedescendant={
            isOpen && activeIndex >= 0 ? `${id}-opt-${activeIndex}` : undefined
          }
          value={draftText}
          onFocus={() => {
            setIsFocused(true);
            setHasTypedSinceFocus(false);
            setIsOpen(true);
          }}
          onBlur={() => {
            setIsFocused(false);
            setHasTypedSinceFocus(false);
            setIsOpen(false);
            setActiveIndex(-1);
          }}
          onChange={(e) => {
            const val = e.target.value;
            setDraftText(val);
            setHasTypedSinceFocus(true);
            setIsOpen(true);
            setActiveIndex(-1);
            setGpsStatus(null);
            const exact = resolveExactPlace(val);
            if (exact) {
              onSelectPlace(exact);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          className="surface-interactive touch-target w-full rounded-lg py-2 pe-9 ps-3 text-sm"
          style={{ color: 'var(--text-primary)' }}
        />
        {draftText.length > 0 ? (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleClear}
            aria-label={`Clear ${label.toLowerCase()}`}
            className="touch-target absolute end-1 inline-flex items-center justify-center rounded p-1"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ) : (
          <Search
            className="pointer-events-none absolute end-2.5 size-3.5"
            style={{ color: 'var(--text-secondary)' }}
            aria-hidden="true"
          />
        )}
      </div>

      {isOpen ? (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={`${label} suggestions`}
          className="surface-card absolute top-full z-40 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border p-1 shadow-xl"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          {isSearchingOnline ? (
            <li
              className="flex items-center gap-2 px-2.5 py-2 text-xs"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              Searching Karachi map...
            </li>
          ) : null}

          {mergedSuggestions.length === 0 && !isSearchingOnline ? (
            <li
              className="px-2.5 py-2 text-xs"
              style={{ color: 'var(--text-secondary)' }}
            >
              No matching Karachi stops or areas found.
            </li>
          ) : (
            mergedSuggestions.map((place, idx) => {
              const isActive = idx === activeIndex;
              const nearestName = STOPS[place.nearestStopId]?.name;
              return (
                <li
                  key={place.id}
                  id={`${id}-opt-${idx}`}
                  role="option"
                  aria-selected={isActive}
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commitSelection(place)}
                    className="flex w-full items-start justify-between gap-2 rounded-md px-2.5 py-2 text-start text-xs transition"
                    style={{
                      backgroundColor: isActive
                        ? 'var(--surface-interactive)'
                        : 'transparent',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <span className="flex min-w-0 items-start gap-2">
                      <MapPin
                        className="mt-0.5 size-3.5 shrink-0"
                        style={{
                          color:
                            place.kind === 'stop'
                              ? 'var(--fleet-green-line)'
                              : 'var(--grab-bar-yellow)',
                        }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">
                          {place.name}
                          {languageMode === 'en-ur' && place.urduName !== place.name
                            ? ` — ${place.urduName}`
                            : ''}
                        </span>
                        {place.kind === 'landmark' && nearestName ? (
                          <span
                            className="font-mono-tabular block text-[0.6875rem]"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Nearest: {nearestName} ({place.feederDistanceKm.toFixed(1)} km)
                          </span>
                        ) : (
                          <span
                            className="font-mono-tabular block text-[0.6875rem]"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Transit stop
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      ) : null}

      {gpsStatus ? (
        <span className="text-[0.6875rem] text-amber-400">{gpsStatus}</span>
      ) : selectedPlace && selectedPlace.kind === 'landmark' ? (
        <span
          className="font-mono-tabular text-[0.6875rem]"
          style={{ color: 'var(--text-secondary)' }}
        >
          Nearest stop: {STOPS[selectedPlace.nearestStopId]?.name} (
          {selectedPlace.feederDistanceKm.toFixed(1)} km)
        </span>
      ) : null}
    </div>
  );
}
