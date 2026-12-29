import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/supabase-auth-middleware";
import { z } from "zod";

function geocodeVariants(address: string): string[] {
  const a = address.replace(/\s+/g, " ").trim();
  const out: string[] = [];
  const add = (s: string) => {
    const t = s.replace(/\s+/g, " ").trim();
    if (t && !out.includes(t)) out.push(t);
  };
  add(a);
  add(a.replace(/^(?:unit|u|apt|apartment|lot)\s*[\w]+\s*[/,-]\s*/i, ""));
  add(a.replace(/^(\d+)\s*\/\s*/i, "$1 "));
  if (!/australia/i.test(a)) add(`${a}, Australia`);
  return out;
}

const Input = z.object({
  apiKey: z.string().min(8),
  size: z.string().default("640x640"),
  scale: z.string().default("2"),
  maptype: z.string().default("roadmap"),
  markers: z.array(z.string().min(1)).min(1).max(40),
  center: z.string().optional(),
  zoom: z.number().int().min(1).max(21).optional(),
});

const GeocodeInput = z.object({
  apiKey: z.string().min(8),
  addresses: z.array(z.string().min(1)).min(1).max(80),
});

export const geocodeGoogleAddresses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => GeocodeInput.parse(input))
  .handler(async ({ data }) => {
    const results: Array<{
      address: string;
      lat: number | null;
      lng: number | null;
      status: string;
      error?: string;
    }> = [];
    for (const address of data.addresses) {
      const queries = geocodeVariants(address);
      let placed: { lat: number; lng: number; status: string; error?: string } | null = null;
      for (const query of queries) {
        const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
        url.searchParams.set("address", query);
        url.searchParams.set("region", "au");
        url.searchParams.set("components", "country:AU");
        url.searchParams.set("key", data.apiKey.trim());
        const res = await fetch(url);
        const json = (await res.json()) as {
          status?: string;
          error_message?: string;
          results?: Array<{ geometry?: { location?: { lat: number; lng: number } } }>;
        };
        const loc = json.results?.[0]?.geometry?.location;
        if (json.status === "OK" && loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
          placed = { lat: loc.lat, lng: loc.lng, status: json.status };
          break;
        }
        placed = {
          lat: NaN,
          lng: NaN,
          status: json.status || `HTTP_${res.status}`,
          error: json.error_message,
        };
        if (json.status === "REQUEST_DENIED" || json.status === "OVER_QUERY_LIMIT") break;
      }
      results.push({
        address,
        lat: placed && Number.isFinite(placed.lat) ? placed.lat : null,
        lng: placed && Number.isFinite(placed.lng) ? placed.lng : null,
        status: placed?.status || "ZERO_RESULTS",
        error: placed?.error,
      });
    }
    return { results };
  });

export const fetchGoogleStaticMap = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => Input.parse(input))
  .handler(async ({ data }) => {
    const params = new URLSearchParams({
      size: data.size,
      scale: data.scale,
      maptype: data.maptype,
      key: data.apiKey.trim(),
    });
    if (data.center) params.set("center", data.center);
    if (data.zoom != null) params.set("zoom", String(data.zoom));
    for (const marker of data.markers) {
      params.append("markers", marker);
    }
    const url = `https://maps.googleapis.com/maps/api/staticmap?${params.toString()}`;
    const res = await fetch(url);
    const mime = (res.headers.get("content-type") || "").toLowerCase();
    const buf = Buffer.from(await res.arrayBuffer());
    if (!res.ok || mime.includes("text") || mime.includes("json")) {
      const text = buf.toString("utf8").replace(/<[^>]+>/g, " ").trim();
      throw new Error(
        text.slice(0, 220) || `Static map request failed (${res.status}). Enable Maps Static API on this key.`,
      );
    }
    if (buf.byteLength < 800) {
      throw new Error("Google returned an empty or error map image. Enable Maps Static API and check the key.");
    }
    return {
      mime: mime.startsWith("image/") ? mime : "image/png",
      base64: buf.toString("base64"),
    };
  });

const NearbyInput = z.object({
  apiKey: z.string().min(8),
  lat: z.number(),
  lng: z.number(),
  radiusM: z.number().int().min(200).max(20000).default(5000),
});

type PlaceHit = {
  name: string;
  vicinity?: string;
  lat?: number;
  lng?: number;
  primaryType?: string;
  types?: string[];
};

type NewPlace = {
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  primaryType?: string;
  types?: string[];
};

function mapNewPlaces(places: NewPlace[] | undefined, limit: number): PlaceHit[] {
  return (places ?? [])
    .slice(0, limit)
    .map((p) => ({
      name: String(p.displayName?.text ?? "").trim(),
      vicinity: p.formattedAddress,
      lat: p.location?.latitude,
      lng: p.location?.longitude,
      primaryType: p.primaryType,
      types: Array.isArray(p.types) ? p.types : undefined,
    }))
    .filter((p) => p.name);
}

export const fetchNearbyAmenities = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => NearbyInput.parse(input))
  .handler(async ({ data }) => {
    const types = [
      "school",
      "primary_school",
      "secondary_school",
      "university",
      "supermarket",
      "shopping_mall",
      "train_station",
      "bus_station",
      "transit_station",
      "hospital",
    ] as const;
    const schoolTypes = new Set(["school", "primary_school", "secondary_school"]);
    const out: Record<(typeof types)[number], PlaceHit[]> = {
      school: [],
      primary_school: [],
      secondary_school: [],
      university: [],
      supermarket: [],
      shopping_mall: [],
      train_station: [],
      bus_station: [],
      transit_station: [],
      hospital: [],
    };
    for (const type of types) {
      try {
        const body: Record<string, unknown> = {
          includedTypes: [type],
          maxResultCount: 20,
          rankPreference: "DISTANCE",
          locationRestriction: {
            circle: {
              center: { latitude: data.lat, longitude: data.lng },
              radius: data.radiusM,
            },
          },
        };
        if (schoolTypes.has(type)) {
          body.excludedTypes = [
            "fitness_center",
            "gym",
            "sports_club",
            "sports_coaching",
            "sports_school",
            "university",
          ];
        }
        const res = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": data.apiKey.trim(),
            "X-Goog-FieldMask":
              "places.displayName,places.formattedAddress,places.location,places.primaryType,places.types",
          },
          body: JSON.stringify(body),
        });
        const json = (await res.json()) as { places?: NewPlace[]; error?: { message?: string } };
        if (!res.ok) continue;
        out[type] = mapNewPlaces(json.places, 20);
      } catch {
        /* Places not enabled — skip this type */
      }
    }
    return out;
  });

const TextSearchInput = z.object({
  apiKey: z.string().min(8),
  query: z.string().min(3),
  lat: z.number().optional(),
  lng: z.number().optional(),
  radiusM: z.number().int().min(1000).max(50000).optional(),
});

export const fetchPlaceTextSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => TextSearchInput.parse(input))
  .handler(async ({ data }) => {
    const body: Record<string, unknown> = { textQuery: data.query };
    if (data.lat != null && data.lng != null) {
      const circle = {
        center: { latitude: data.lat, longitude: data.lng },
        radius: data.radiusM ?? 15000,
      };
      if (data.radiusM != null) body.locationRestriction = { circle };
      else body.locationBias = { circle };
    }
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": data.apiKey.trim(),
        "X-Goog-FieldMask":
          "places.displayName,places.formattedAddress,places.location,places.primaryType,places.types",
      },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as { places?: NewPlace[] };
    if (!res.ok) return { results: [] as PlaceHit[] };
    return { results: mapNewPlaces(json.places, 10) };
  });

const MotorwayInput = z.object({
  apiKey: z.string().min(8),
  lat: z.number(),
  lng: z.number(),
  suburb: z.string().min(1),
});

type RouteStep = {
  distanceMeters?: number;
  startLocation?: { latLng?: { latitude?: number; longitude?: number } };
  navigationInstruction?: { instructions?: string; maneuver?: string };
};

/** Driving distance to the nearest freeway or motorway on-ramp, from Routes steps. */
export const fetchNearestMotorwayAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => MotorwayInput.parse(input))
  .handler(async ({ data }) => {
    const key = data.apiKey.trim();
    const probeKm = 120;
    const dLat = probeKm / 111;
    const dLng = probeKm / (111 * Math.max(0.2, Math.cos((data.lat * Math.PI) / 180)));
    const destinations = [
      { lat: data.lat + dLat, lng: data.lng },
      { lat: data.lat - dLat, lng: data.lng },
      { lat: data.lat, lng: data.lng + dLng },
      { lat: data.lat, lng: data.lng - dLng },
    ];

    const clean = (text: string) => text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const isRamp = (maneuver: string, text: string) =>
      /^(RAMP_|MERGE|FORK_)/.test(maneuver) || /\b(ramp|merge onto|onto the)\b/i.test(text);
    const isMotorwayRoad = (text: string) =>
      /\b(motorway|freeway)\b/i.test(text) || /\bM\d{1,2}\b/.test(text);
    const roadName = (text: string) => {
      const named = text.match(/(?:onto|on)\s+(?:the\s+)?(.+?(?:motorway|freeway))/i);
      if (named) return named[1].replace(/^the\s+/i, "").trim();
      const route = text.match(/\b(M\d{1,2})\b/);
      if (route) return route[1];
      const onto = text.match(/(?:onto|on)\s+(?:the\s+)?([^,]+)/i);
      return onto ? onto[1].replace(/^the\s+/i, "").trim() : text;
    };

    let best: {
      name: string;
      ramp: string;
      driveKm: number;
      lat: number;
      lng: number;
    } | null = null;

    for (const dest of destinations) {
      try {
        const res = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": key,
            "X-Goog-FieldMask":
              "routes.legs.steps.distanceMeters,routes.legs.steps.startLocation,routes.legs.steps.navigationInstruction",
          },
          body: JSON.stringify({
            origin: { location: { latLng: { latitude: data.lat, longitude: data.lng } } },
            destination: { location: { latLng: { latitude: dest.lat, longitude: dest.lng } } },
            travelMode: "DRIVE",
            routingPreference: "TRAFFIC_UNAWARE",
            units: "METRIC",
            regionCode: "AU",
            languageCode: "en-AU",
          }),
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          routes?: Array<{ legs?: Array<{ steps?: RouteStep[] }> }>;
        };
        const steps = json.routes?.[0]?.legs?.[0]?.steps ?? [];
        let metres = 0;
        for (const step of steps) {
          metres += step.distanceMeters ?? 0;
          const text = clean(step.navigationInstruction?.instructions ?? "");
          const maneuver = step.navigationInstruction?.maneuver ?? "";
          if (!isRamp(maneuver, text) || !isMotorwayRoad(text)) continue;
          const start = step.startLocation?.latLng;
          if (start?.latitude == null || start?.longitude == null) continue;
          const driveKm = metres / 1000;
          if (!best || driveKm < best.driveKm) {
            best = {
              name: roadName(text),
              ramp: text,
              driveKm,
              lat: start.latitude,
              lng: start.longitude,
            };
          }
          break;
        }
      } catch {
        /* this direction optional */
      }
    }
    return { access: best };
  });
