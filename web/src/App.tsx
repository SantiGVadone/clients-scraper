import { useEffect, useRef, useState } from "react";
import {
  exportCsvUrl,
  fetchProviders,
  geocodeAddress,
  planRoute,
  searchPlaces,
} from "./api";
import { initialForm, toSearchParams, type FormState } from "./form";
import { FiltersSheet } from "./components/FiltersSheet";
import { ResultsSkeleton, ResultsTable } from "./components/ResultsTable";
import { RemovedStops } from "./components/RemovedStops";
import { RouteMap } from "./components/RouteMap";
import { RoutePlanner } from "./components/RoutePlanner";
import { RouteResults } from "./components/RouteResults";
import { SearchForm } from "./components/SearchForm";
import type {
  GeocodedPlace,
  Place,
  ProviderCapabilities,
  ProviderDescriptor,
  ProviderName,
  RouteMode,
  RouteResult,
  SearchParams,
  SearchResponse,
} from "./types";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Error desconocido.";
}

export default function App() {
  const [form, setForm] = useState<FormState>(initialForm);
  const [providers, setProviders] = useState<ProviderDescriptor[]>([]);
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [lastParams, setLastParams] = useState<SearchParams | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [originAddress, setOriginAddress] = useState("");
  const [origin, setOrigin] = useState<GeocodedPlace | null>(null);
  const [destinationAddress, setDestinationAddress] = useState("");
  const [destination, setDestination] = useState<GeocodedPlace | null>(null);
  const [mode, setMode] = useState<RouteMode>("mobile");
  const [routeResult, setRouteResult] = useState<RouteResult | null>(null);
  const [visitedIds, setVisitedIds] = useState<string[]>([]);
  const [removedPlaces, setRemovedPlaces] = useState<Place[]>([]);
  const [selectedWithoutLocation, setSelectedWithoutLocation] = useState<string[]>([]);
  const [geocoding, setGeocoding] = useState(false);
  const [destinationGeocoding, setDestinationGeocoding] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    fetchProviders()
      .then(setProviders)
      .catch((cause: unknown) => setError(messageOf(cause)));
  }, []);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]): void => {
    setForm((previous) => ({ ...previous, [key]: value }));
  };

  // "auto" se resuelve en el backend; acá solo elegimos las capabilities visibles.
  const activeName: ProviderName =
    form.provider === "auto"
      ? (providers.find((provider) => provider.enabled)?.name ?? "osm")
      : form.provider;
  const capabilities: ProviderCapabilities = providers.find(
    (provider) => provider.name === activeName,
  )?.capabilities ?? { reviews: true, rating: true };

  const handleSubmit = async (sourceForm: FormState = form): Promise<void> => {
    const params = toSearchParams(sourceForm, capabilities);
    setLoading(true);
    setError(null);
    try {
      const result = await searchPlaces(params);
      setResponse(result);
      setLastParams(params);
      setRouteResult(null);
      setVisitedIds([]);
      setRemovedPlaces([]);
      setSelectedWithoutLocation([]);
    } catch (cause: unknown) {
      setError(messageOf(cause));
      setResponse(null);
      setLastParams(null);
      setRouteResult(null);
    } finally {
      setLoading(false);
    }
  };

  const resolveAddress = async (
    address: string,
    setBusy: (busy: boolean) => void,
    onResolved: (place: GeocodedPlace | null) => void,
  ): Promise<void> => {
    if (!address.trim()) return;
    setBusy(true);
    setError(null);
    try {
      onResolved(await geocodeAddress(address.trim()));
    } catch (cause: unknown) {
      setError(messageOf(cause));
      onResolved(null);
    } finally {
      setBusy(false);
    }
  };

  const handleGeocode = (): Promise<void> =>
    resolveAddress(originAddress, setGeocoding, setOrigin);

  const handleGeocodeDestination = (): Promise<void> =>
    resolveAddress(destinationAddress, setDestinationGeocoding, setDestination);

  const replan = async (places: readonly Place[]): Promise<void> => {
    if (!origin || places.length === 0) {
      setRouteResult(null);
      return;
    }
    setPlanning(true);
    setError(null);
    try {
      const result = await planRoute({
        origin,
        places: [...places],
        mode,
        ...(destination ? { destination } : {}),
      });
      setRouteResult(result);
    } catch (cause: unknown) {
      setError(messageOf(cause));
    } finally {
      setPlanning(false);
    }
  };

  const handlePlan = async (): Promise<void> => {
    if (!origin || !response) return;
    setVisitedIds([]);
    setRemovedPlaces([]);
    setSelectedWithoutLocation([]);
    await replan(response.results);
  };

  const toggleVisited = (id: string): void => {
    setVisitedIds((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
    );
  };

  const applyRemoved = async (removed: readonly Place[]): Promise<void> => {
    setRemovedPlaces([...removed]);
    const removedIds = new Set(removed.map((place) => place.id));
    await replan((response?.results ?? []).filter((place) => !removedIds.has(place.id)));
  };

  const removeStop = (id: string): void => {
    const stop = routeResult?.ordered.find((item) => item.place.id === id)?.place;
    if (!stop || removedPlaces.some((place) => place.id === id)) return;
    void applyRemoved([...removedPlaces, stop]);
  };

  const restoreStop = (id: string): void => {
    void applyRemoved(removedPlaces.filter((place) => place.id !== id));
  };

  const toggleWithoutLocation = (id: string): void => {
    setSelectedWithoutLocation((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
    );
  };

  const closeFilters = (): void => {
    setFiltersOpen(false);
    filtersButtonRef.current?.focus();
  };

  const applyFilters = (draft: FormState): void => {
    setForm(draft);
    closeFilters();
    if (response) void handleSubmit(draft);
  };

  const activeFilterCount = [
    form.hasWebsite !== "",
    form.hasPhone !== "",
    form.minReviews !== "",
    form.minRating !== "",
  ].filter(Boolean).length;

  const currentStep = routeResult ? 3 : response ? 2 : 1;
  const steps = ["Buscar", "Elegir", "Recorrido"];

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <div className="brand">
            <h1>ClientsScraper</h1>
            <p className="lede">Encontrá negocios para ofrecerles lo que vendés.</p>
          </div>
          <nav className="steps" aria-label="Pasos del flujo">
            {steps.map((label, index) => {
              const number = index + 1;
              return (
                <span
                  key={label}
                  className="step"
                  aria-current={number === currentStep ? "step" : undefined}
                >
                  <b>{number}</b>
                  <span className="step-label">{label}</span>
                </span>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="workspace">
        <div className="search-shell">
          <SearchForm
            form={form}
            providers={providers}
            response={response}
            loading={loading}
            onChange={update}
            onSubmit={() => void handleSubmit()}
          />
        </div>
        {error && (
          <div className="error" role="alert">
            <strong>No pudimos completar la acción.</strong>
            <p>{error}</p>
            <p className="hint">Revisá los datos o probá otra vez en unos segundos.</p>
          </div>
        )}

        {response && (
          <>
            <section
              className="results-section"
              aria-labelledby="results-title"
              aria-live="polite"
              aria-busy={loading}
            >
              <div className="results-header">
                <div>
                  <h2 id="results-title">Elegí a quién visitar</h2>
                  <p className="result-count" aria-live="polite">
                    {response.results.length} negocios
                  </p>
                </div>
                {lastParams && (
                  <a
                    className={`button button--quiet ${response.results.length === 0 ? "disabled" : ""}`}
                    href={exportCsvUrl(lastParams)}
                    download="clientscraper.csv"
                    aria-disabled={response.results.length === 0}
                  >
                    Exportar CSV
                  </a>
                )}
              </div>

              {response.warnings.length > 0 && (
                <div className="warnings">
                  <strong>Tené en cuenta</strong>
                  <ul>
                    {response.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}

              {loading ? <ResultsSkeleton /> : <ResultsTable results={response.results} />}
            </section>

            <section className="route-step" aria-labelledby="origin-title">
              <RoutePlanner
                address={originAddress}
                origin={origin}
                destinationAddress={destinationAddress}
                destination={destination}
                mode={mode}
                geocoding={geocoding}
                destinationGeocoding={destinationGeocoding}
                planning={planning}
                canPlan={response.results.length > 0}
                onAddressChange={setOriginAddress}
                onGeocode={() => void handleGeocode()}
                onDestinationAddressChange={setDestinationAddress}
                onGeocodeDestination={() => void handleGeocodeDestination()}
                onClearDestination={() => {
                  setDestination(null);
                  setDestinationAddress("");
                }}
                onModeChange={setMode}
                onPlan={() => void handlePlan()}
              />

              {routeResult && (
                <div className="route-layout">
                  <RouteResults
                    result={routeResult}
                    destinationLabel={destination?.label}
                    visitedIds={visitedIds}
                    selectedWithoutLocation={selectedWithoutLocation}
                    onToggleVisited={toggleVisited}
                    onRemoveStop={removeStop}
                    onToggleWithoutLocation={toggleWithoutLocation}
                    planning={planning}
                  />
                  <RouteMap result={routeResult} visitedIds={visitedIds} />
                </div>
              )}

              <RemovedStops
                places={removedPlaces}
                disabled={planning}
                onRestore={restoreStop}
              />
            </section>
          </>
        )}
      </main>

      <button
        ref={filtersButtonRef}
        type="button"
        className="filters-fab"
        onClick={() => setFiltersOpen(true)}
        aria-expanded={filtersOpen}
        aria-haspopup="dialog"
      >
        Filtros
        {activeFilterCount > 0 && (
          <span className="filters-fab-count" aria-label={`${activeFilterCount} filtros activos`}>
            {activeFilterCount}
          </span>
        )}
      </button>

      <FiltersSheet
        open={filtersOpen}
        form={form}
        capabilities={capabilities}
        resultCount={response?.results.length}
        onApply={applyFilters}
        onClose={closeFilters}
      />
    </>
  );
}
